#!/usr/bin/env node
/**
 * Sends a release to the Sedaia API through `/v2/ci` from a CI job, such as a Forgejo Actions
 * workflow. Plain Node (global `fetch`, `node:crypto`, `node:fs`), no dependencies.
 *
 * Order: `GET /v2/ci/whoami` (fail fast on a bad key, check the branch and project), then
 * `POST /v2/ci/releases` with an `Idempotency-Key`, then a `PUT` of each file to its upload URL,
 * then each upload's finish call, then, only for a `publish` key and when asked,
 * `POST /v2/ci/releases/{id}/publish`.
 *
 * The token, the Authorization header and the upload URLs (which are presigned) are never
 * printed; the log holds build names, sizes and statuses only. See docs/ci-publishing.md.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

/** Content type sent for a build whose manifest entry names none. */
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

/** Most extra tries after a network error, a 5xx or a 429. */
const MAX_RETRIES = 3;

/** First wait before a retry, doubled each time. */
const BACKOFF_MS = 1000;

/** Longest wait honoured from a `Retry-After`. */
const MAX_RETRY_AFTER_MS = 120_000;

/** A failed run: the API's error code and message, or this script's own. */
export class CiPublishError extends Error {
    /**
     * @param {string} code The API's error code, or a script code such as `bad_input`.
     * @param {string} message
     * @param {number} [status] The HTTP status, if the API answered.
     */
    constructor(code, message, status) {
        super(message);
        this.name = 'CiPublishError';
        this.code = code;
        this.status = status;
    }
}

const defaultSleep = (ms) => delay(ms);

/** SHA-256 (hex) of a file, read as a stream. */
function hashFile(path) {
    return new Promise((done, fail) => {
        const hash = createHash('sha256');
        createReadStream(path)
            .on('data', (chunk) => hash.update(chunk))
            .on('error', fail)
            .on('end', () => done(hash.digest('hex')));
    });
}

/** Seconds from a `Retry-After` header (a number of seconds), in ms; `null` if unusable. */
function retryAfterMs(response) {
    const seconds = Number(response.headers.get('Retry-After'));
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
}

/** What went wrong with a request that threw, without the URL a message may hold. */
function describeNetworkError(error) {
    const code = error?.cause?.code ?? error?.code;
    return code ? `network error (${code})` : 'network error';
}

/** Turns a refused response into a {@link CiPublishError} from its JSON body. */
async function refusal(response) {
    let body = null;
    try {
        body = await response.json();
    } catch {
        // not JSON
    }
    const limited = response.status === 429 && !body?.code;
    const code = limited
        ? 'rate_limited'
        : (body?.code ?? body?.error ?? `http_${response.status}`);
    const message =
        typeof body?.message === 'string'
            ? body.message
            : limited && typeof body?.error === 'string'
              ? body.error
              : `The API answered ${response.status}`;
    return new CiPublishError(code, message, response.status);
}

/**
 * Runs a release through `/v2/ci`.
 *
 * @param {object} options
 * @param {string} options.apiUrl The API origin (`SEDAIA_API_URL`).
 * @param {string} options.token The key's token (`SEDAIA_CI_KEY`).
 * @param {string} options.project The project slug the key must belong to (`SEDAIA_PROJECT`).
 * @param {object} options.manifest The manifest template's shape: `branch`, `version`,
 *   `changelog`, optional `notes`, and `builds` of `name`, `fileName`, `contentType` and the
 *   local file's `path`. Size and hash are computed here, and any given are ignored.
 * @param {string} [options.baseDir] Directory the builds' relative paths are read from.
 * @param {string} options.idempotencyKey Sent as `Idempotency-Key` on the release POST.
 * @param {boolean} [options.publish] Publish after the uploads, if the key's scope allows it.
 * @param {typeof fetch} [options.fetch]
 * @param {{ info(message: string): void, warn(message: string): void }} [options.logger]
 * @param {(ms: number) => Promise<void>} [options.sleep]
 * @return {Promise<{ id: string, state: string, published: boolean }>}
 */
export async function ciPublish(options) {
    const {
        token,
        project,
        manifest,
        baseDir = process.cwd(),
        idempotencyKey,
        publish = false,
        fetch: fetchImpl = globalThis.fetch,
        logger = {
            info: (message) => console.log(message),
            warn: (message) => console.warn(`warning: ${message}`),
        },
        sleep = defaultSleep,
    } = options;
    const apiUrl = options.apiUrl.replace(/\/+$/, '');
    const { info, warn } = logger;

    /**
     * One request, retried on a network error or 5xx and, after its `Retry-After`, a 429. Other
     * 4xx answers come back at once. Nothing it logs holds a URL or a header.
     */
    async function send(label, url, init) {
        for (let attempt = 0; ; attempt++) {
            let response;
            let problem;
            let wait = BACKOFF_MS * 2 ** attempt;
            try {
                response = await fetchImpl(url, init);
                if (response.status === 429) {
                    problem = 'rate limited (429)';
                    wait = retryAfterMs(response) ?? wait;
                } else if (response.status >= 500) {
                    problem = `server error (${response.status})`;
                }
            } catch (error) {
                problem = describeNetworkError(error);
            }
            if (!problem) return response;
            if (attempt >= MAX_RETRIES) {
                if (response) throw await refusal(response);
                throw new CiPublishError(
                    'network_error',
                    `${label}: ${problem}`,
                );
            }
            warn(
                `${label}: ${problem}, retrying in ${Math.round(wait / 1000)}s (${attempt + 1}/${MAX_RETRIES})`,
            );
            await sleep(wait);
        }
    }

    const api = async (label, method, path, body, extra = {}) => {
        const response = await send(label, `${apiUrl}/v2/ci${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(body === undefined
                    ? {}
                    : { 'Content-Type': 'application/json' }),
                ...extra,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) throw await refusal(response);
        return response.json();
    };

    // region Local files
    const builds = [];
    for (const build of manifest.builds ?? []) {
        if (!build.path) {
            throw new CiPublishError(
                'bad_input',
                `Build ${build.name} has no path in the manifest`,
            );
        }
        const path = resolve(baseDir, build.path);
        let size;
        try {
            size = (await stat(path)).size;
        } catch {
            throw new CiPublishError(
                'bad_input',
                `Build ${build.name}: the file ${build.path} can't be read`,
            );
        }
        builds.push({
            name: build.name,
            fileName: build.fileName,
            size,
            contentType: build.contentType || DEFAULT_CONTENT_TYPE,
            sha256: await hashFile(path),
            path,
        });
        info(`build ${build.name}: ${size} bytes`);
    }
    // endregion

    // region Key and target
    const who = await api('whoami', 'GET', '/whoami');
    info(`key "${who.name}" (${who.scope}) accepted`);
    const target = who.target;
    if (!target) {
        throw new CiPublishError(
            'not_found',
            "The key's project no longer exists",
        );
    }
    if (target.project !== project) {
        throw new CiPublishError(
            'project_mismatch',
            `The key belongs to project ${target.project}, not ${project}`,
        );
    }
    if (!target.branches.some((b) => b.key === manifest.branch)) {
        throw new CiPublishError(
            'branch_not_allowed',
            `The key can't write the ${manifest.branch} branch (allowed: ${target.branches.map((b) => b.key).join(', ') || 'none'})`,
        );
    }
    if (target.builds.length > 0) {
        for (const build of builds) {
            if (!target.builds.some((t) => t.name === build.name)) {
                warn(
                    `build ${build.name} isn't one of the project's builds (${target.builds.map((t) => t.name).join(', ')})`,
                );
            }
        }
    }
    // endregion

    // region Draft and uploads
    const payload = {
        branch: manifest.branch,
        version: manifest.version,
        changelog: manifest.changelog ?? '',
        ...(manifest.notes ? { notes: manifest.notes } : {}),
        builds: builds.map((build) => ({
            name: build.name,
            fileName: build.fileName,
            size: build.size,
            contentType: build.contentType,
            sha256: build.sha256,
        })),
    };
    const created = await api('create release', 'POST', '/releases', payload, {
        'Idempotency-Key': idempotencyKey,
    });
    const { release, uploads } = created;
    info(
        `release ${release.id} is a draft with ${release.builds.length} builds, ${uploads.length} to upload`,
    );

    for (const upload of uploads) {
        const build = builds.find((b) => b.name === upload.name);
        if (!build) {
            throw new CiPublishError(
                'bad_input',
                `The API asked for build ${upload.name}, which the manifest doesn't have`,
            );
        }
        const bytes = await readFile(build.path);
        const response = await send(`upload ${build.name}`, upload.url, {
            method: upload.method,
            headers: upload.headers,
            body: bytes,
        });
        if (!response.ok) {
            throw new CiPublishError(
                'upload_failed',
                `Uploading ${build.name} failed with status ${response.status}`,
                response.status,
            );
        }
        info(`build ${build.name}: uploaded`);
        await api(
            `finish ${build.name}`,
            'POST',
            `/releases/${release.id}/builds/${upload.buildId}/upload/finish`,
            { uploadId: upload.uploadId },
        );
        info(`build ${build.name}: verified`);
    }
    // endregion

    let state = release.state;
    let published = false;
    if (publish) {
        if (who.scope !== 'publish') {
            warn(
                'Not publishing: this key has the draft scope; a person publishes the draft',
            );
        } else {
            const done = await api(
                'publish',
                'POST',
                `/releases/${release.id}/publish`,
            );
            state = done.state;
            published = true;
            info(`release ${release.id}: ${state}`);
        }
    } else {
        info('Left as a draft: publishing was not requested');
    }
    return { id: release.id, state, published };
}

// region CLI
const USAGE = `Usage: ci-publish.mjs [--manifest <file>] [--changelog <file>] [--version <v>]
                     [--idempotency-key <key>] [--publish]

Sends a release to the Sedaia API through /v2/ci.

Environment:
  SEDAIA_CI_KEY    The key's token (an Actions secret)
  SEDAIA_API_URL   The API origin, such as https://api.sedaia-designs.org
  SEDAIA_PROJECT   The project's slug; must be the key's project

Options:
  --manifest <file>          Manifest JSON (default ci-manifest.json). Like the setup block's
                             manifest, with each build's local "path"; size and SHA-256 are
                             computed here. Relative paths are read from the manifest's folder.
  --changelog <file>         Read the changelog from this file instead of the manifest
  --version <version>        Replace the manifest's version
  --idempotency-key <key>    Default: $SEDAIA_IDEMPOTENCY_KEY, else <repo>@<tag> from
                             GITHUB_REPOSITORY and GITHUB_REF_NAME
  --publish                  Publish after uploading (a publish key only); also
                             SEDAIA_PUBLISH=true
  --help                     Show this text`;

/**
 * Runs the command line.
 *
 * @param {string[]} argv Arguments after the script name.
 * @param {Record<string, string | undefined>} env
 * @return {Promise<number>} The exit code.
 */
export async function main(argv, env) {
    let values;
    try {
        ({ values } = parseArgs({
            args: argv,
            options: {
                manifest: { type: 'string' },
                changelog: { type: 'string' },
                version: { type: 'string' },
                'idempotency-key': { type: 'string' },
                publish: { type: 'boolean' },
                help: { type: 'boolean' },
            },
            allowPositionals: false,
        }));
    } catch (error) {
        console.error(`error: ${error.message}\n\n${USAGE}`);
        return 2;
    }
    if (values.help) {
        console.log(USAGE);
        return 0;
    }

    const missing = [
        'SEDAIA_CI_KEY',
        'SEDAIA_API_URL',
        'SEDAIA_PROJECT',
    ].filter((name) => !env[name]);
    if (missing.length > 0) {
        console.error(
            `error: set ${missing.join(', ')} (see docs/ci-publishing.md)\n\n${USAGE}`,
        );
        return 2;
    }

    try {
        const manifestPath = resolve(values.manifest ?? 'ci-manifest.json');
        let manifest;
        try {
            manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        } catch (error) {
            throw new CiPublishError(
                'bad_input',
                `The manifest ${manifestPath} can't be read as JSON: ${error.message}`,
            );
        }
        if (values.changelog) {
            manifest.changelog = await readFile(
                resolve(values.changelog),
                'utf8',
            );
        }
        if (values.version) manifest.version = values.version;

        const idempotencyKey =
            values['idempotency-key'] ??
            env.SEDAIA_IDEMPOTENCY_KEY ??
            (env.GITHUB_REPOSITORY && env.GITHUB_REF_NAME
                ? `${env.GITHUB_REPOSITORY}@${env.GITHUB_REF_NAME}`
                : undefined);
        if (!idempotencyKey) {
            throw new CiPublishError(
                'bad_input',
                'No idempotency key: pass --idempotency-key or set SEDAIA_IDEMPOTENCY_KEY',
            );
        }

        await ciPublish({
            apiUrl: env.SEDAIA_API_URL,
            token: env.SEDAIA_CI_KEY,
            project: env.SEDAIA_PROJECT,
            manifest,
            baseDir: dirname(manifestPath),
            idempotencyKey,
            publish: values.publish === true || env.SEDAIA_PUBLISH === 'true',
        });
        return 0;
    } catch (error) {
        if (error instanceof CiPublishError) {
            console.error(`error ${error.code}: ${error.message}`);
        } else {
            console.error(`error: ${error?.message ?? 'unexpected failure'}`);
        }
        return 1;
    }
}

if (
    process.argv[1] &&
    fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
    process.exitCode = await main(process.argv.slice(2), process.env);
}
// endregion
