// End-to-end spec for the CI routes: a key's release from manifest to publish through the real
// app, against a real PostgreSQL with every migration applied and an in-memory bucket. The steps
// build on each other, so they run in order and share their state.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own project, keys and account, leaving the seed untouched,
// and removes them afterwards. The rate limit bindings are stubbed to always allow.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { memoryBucket, sha256, stubWorkersGlobals } from '~/test/workers.ts';
import {
    RELEASE_STAGING_PREFIX,
    STORAGE_BUCKET,
} from '~/v2/admin/constants.ts';
import type {
    ReleaseBuild,
    ReleaseResponse,
} from '~/v2/admin/releases/types.ts';
import { mintApiKey } from './lib/tokens';
import type {
    CiErrorResponse,
    CiReleaseResponse,
    CiUpload,
    CiWhoamiResponse,
} from './types';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const ACCOUNT_ID = 'e2e-account';
const CONTENT_TYPE = 'application/x-blender';

const suffix = randomBytes(4).toString('hex');
const SLUG = `e2e-ci-${suffix}`;
const CDN_PREFIX = `e2e/ci-${suffix}/`;
const KEY_NAMES = {
    publisher: 'Publisher',
    drafter: 'Drafter',
    revoked: 'Revoked',
    stable: 'Stable only',
};

type KeyName = keyof typeof KEY_NAMES;

const { bucket, objects } = memoryBucket();
const tokens = {} as Record<KeyName, string>;
const keyIds = {} as Record<KeyName, string>;
let owner: Client;
let projectId: string;
let today: string;
let env: Record<string, unknown>;
let restoreGlobals: () => void;

const allow = { limit: async () => ({ success: true }) };

/** The admin connection runs as the role production's Hyperdrive uses, so grants are checked. */
function asAdminApi(url: string): string {
    const admin = new URL(url);
    admin.searchParams.set('options', '-c role=sedaia_admin_api');
    return admin.toString();
}

/** Removes everything the run made: its audit, uploads, releases, keys and project. */
async function removeFixtures() {
    await owner.query(
        `DELETE FROM admin.audit_log
         WHERE username LIKE $1 OR details->>'lookup' = ANY($2)`,
        [`ci:${SLUG}/%`, lookups],
    );
    if (!projectId) return;
    await owner.query(
        `DELETE FROM admin.storage_uploads
         WHERE api_key_id IN (SELECT id FROM admin.api_keys WHERE project_id = $1)`,
        [projectId],
    );
    await owner.query('DELETE FROM releases WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM admin.api_keys WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM release_branches WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM release_projects WHERE id = $1', [
        projectId,
    ]);
}

const lookups: string[] = [];

/** Inserts a key row for `token`'s lookup and hash, and remembers its id. */
async function insertKey(
    name: KeyName,
    scope: 'draft' | 'publish',
    branches: string[] = [],
    revoked = false,
) {
    const minted = await mintApiKey();
    tokens[name] = minted.token;
    lookups.push(minted.lookup);
    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO admin.api_keys
             (lookup, secret_hash, project_id, name, scope, branches, expires_at, revoked_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() + interval '1 day',
                 CASE WHEN $7 THEN now() ELSE NULL END)
         RETURNING id`,
        [
            minted.lookup,
            Buffer.from(minted.hash),
            projectId,
            KEY_NAMES[name],
            scope,
            branches,
            revoked,
        ],
    );
    keyIds[name] = rows[0]!.id;
}

beforeAll(async () => {
    if (!DATABASE_URL) return;
    if (!LOCAL_HOSTS.includes(new URL(DATABASE_URL).hostname)) {
        throw new Error('TEST_DATABASE_URL must point at a local database');
    }
    restoreGlobals = stubWorkersGlobals();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    // "Cache not purged": no zone is set, as in local dev
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    owner = new Client({ connectionString: DATABASE_URL });
    await owner.connect();
    today = (
        await owner.query<{ today: string }>(
            'SELECT catalog_today()::text AS today',
        )
    ).rows[0]!.today;

    const project = await owner.query<{ id: string }>(
        `INSERT INTO release_projects
             (slug, name, cdn_prefix, multi_build, version_folders, file_name_template)
         VALUES ($1, 'E2E CI', $2, TRUE, TRUE, '{build}.blend')
         RETURNING id`,
        [SLUG, CDN_PREFIX],
    );
    projectId = project.rows[0]!.id;
    await owner.query(
        `INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
         VALUES ($1, 'beta', 'B', 'Previews', 0), ($1, 'stable', 'R', 'Stable', 1)`,
        [projectId],
    );
    await insertKey('publisher', 'publish');
    await insertKey('drafter', 'draft');
    await insertKey('revoked', 'publish', [], true);
    await insertKey('stable', 'publish', ['stable']);

    env = {
        HYPERDRIVE: { connectionString: DATABASE_URL },
        HYPERDRIVE_ADMIN: { connectionString: asAdminApi(DATABASE_URL) },
        ASSETS_BUCKET: bucket,
        ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
        R2_ACCESS_KEY_ID: 'e2e-key',
        R2_SECRET_ACCESS_KEY: 'e2e-secret',
        R2_ACCOUNT_ID: ACCOUNT_ID,
        CI_KEY_RATE_LIMIT: allow,
        CI_KEY_FAIL_RATE_LIMIT: allow,
        CI_KEY_DENIED_AUDIT_LIMIT: allow,
    };
});

afterAll(async () => {
    if (!owner) return;
    try {
        await removeFixtures();
    } finally {
        await owner.end();
        restoreGlobals();
        vi.restoreAllMocks();
    }
});
// endregion

// region Requests
/** Sends a CI request with `who`'s token. */
function send(
    who: KeyName,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
) {
    return createApp().request(
        `/v2/ci${path}`,
        {
            method,
            headers: {
                Authorization: `Bearer ${tokens[who]}`,
                ...(body === undefined
                    ? {}
                    : { 'Content-Type': 'application/json' }),
                ...headers,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        },
        env as unknown as Env,
    );
}

/** Sends a request and reads its JSON, failing on any other status than `status`. */
async function call<T>(
    who: KeyName,
    method: string,
    path: string,
    body: unknown,
    status: number,
    headers?: Record<string, string>,
): Promise<T> {
    const res = await send(who, method, path, body, headers);
    const text = await res.text();
    expect(res.status, `${method} ${path}: ${text}`).toBe(status);
    return JSON.parse(text) as T;
}

/** A build's file contents: distinct per build and revision, so a mixed-up copy shows. */
const fileFor = (name: string, revision = 1) =>
    new TextEncoder().encode(`${name} r${revision} ${'x'.repeat(64)}`);

const manifestBuild = (name: string, revision = 1) => {
    const bytes = fileFor(name, revision);
    return {
        name,
        fileName: `E2E.${name}.blend`,
        size: bytes.byteLength,
        contentType: CONTENT_TYPE,
        sha256: sha256(bytes),
    };
};

const buildOf = (release: ReleaseResponse, key: string): ReleaseBuild =>
    release.builds.find((b) => b.buildKey === key)!;

/**
 * Simulates the workflow's `PUT` into the bucket where the upload's presigned URL points, after
 * checking the URL is signed for the build's staging key, then finishes the upload.
 */
async function putAndFinish(
    release: ReleaseResponse,
    upload: CiUpload,
    bytes: Uint8Array,
): Promise<ReleaseResponse> {
    const build = buildOf(release, upload.name);
    const url = new URL(upload.url);
    const key = `${RELEASE_STAGING_PREFIX}${build.id}/${build.fileName}`;
    expect(url.host).toBe(`${ACCOUNT_ID}.r2.cloudflarestorage.com`);
    expect(url.pathname).toBe(`/${STORAGE_BUCKET}/${key}`);
    expect(upload.headers['Content-Type']).toBe(CONTENT_TYPE);
    objects.set(key, { bytes, contentType: CONTENT_TYPE });
    return call<ReleaseResponse>(
        'publisher',
        'POST',
        `/releases/${release.id}/builds/${build.id}/upload/finish`,
        { uploadId: upload.uploadId },
        200,
    );
}
// endregion

describe.skipIf(!DATABASE_URL)('CI routes, end to end', () => {
    const IDEMPOTENCY = { 'Idempotency-Key': 'e2e/repo@v1.0.0' };
    const manifest = () => ({
        branch: 'beta',
        version: '1.0.0',
        changelog: '## Added\n\n- Everything',
        builds: [manifestBuild('Pack'), manifestBuild('Lite')],
    });
    let release: ReleaseResponse;

    it('answers whoami with the key, its scope and its target', async () => {
        const who = await call<CiWhoamiResponse>(
            'publisher',
            'GET',
            '/whoami',
            undefined,
            200,
        );
        expect(who).toMatchObject({
            name: KEY_NAMES.publisher,
            scope: 'publish',
            target: {
                project: SLUG,
                branches: [
                    { key: 'beta', prefix: 'B' },
                    { key: 'stable', prefix: 'R' },
                ],
                fileNameTemplate: '{build}.blend',
                builds: [],
            },
        });
    });

    it('creates a draft with an upload per build, owned and audited under the key', async () => {
        const created = await call<CiReleaseResponse>(
            'publisher',
            'POST',
            '/releases',
            manifest(),
            201,
            IDEMPOTENCY,
        );
        release = created.release;
        expect(release).toMatchObject({
            projectSlug: SLUG,
            branchKey: 'beta',
            version: '1.0.0',
            state: 'draft',
            createdByApiKey: {
                id: keyIds.publisher,
                name: KEY_NAMES.publisher,
                scope: 'publish',
            },
        });
        expect(created.uploads.map((u) => u.name).sort()).toEqual([
            'Lite',
            'Pack',
        ]);

        const row = await owner.query(
            'SELECT created_by_api_key FROM releases WHERE id = $1',
            [release.id],
        );
        expect(row.rows[0].created_by_api_key).toBe(keyIds.publisher);

        const audit = await owner.query(
            `SELECT api_key_id, user_id, username, result FROM admin.audit_log
             WHERE action = 'release.create' AND username = $1`,
            [`ci:${SLUG}/${KEY_NAMES.publisher}`],
        );
        expect(audit.rows).toEqual([
            {
                api_key_id: keyIds.publisher,
                user_id: null,
                username: `ci:${SLUG}/${KEY_NAMES.publisher}`,
                result: 'success',
            },
        ]);
    });

    it('answers a repeated POST with the same draft and uploads for unverified builds', async () => {
        const again = await call<CiReleaseResponse>(
            'publisher',
            'POST',
            '/releases',
            manifest(),
            200,
            IDEMPOTENCY,
        );
        expect(again.release.id).toBe(release.id);
        expect(again.uploads.map((u) => u.name).sort()).toEqual([
            'Lite',
            'Pack',
        ]);
    });

    it('verifies each build after its file is put, the uploads owned by the key', async () => {
        const again = await call<CiReleaseResponse>(
            'publisher',
            'POST',
            '/releases',
            manifest(),
            200,
            IDEMPOTENCY,
        );
        const pack = again.uploads.find((u) => u.name === 'Pack')!;
        const owners = await owner.query(
            'SELECT api_key_id, user_id FROM admin.storage_uploads WHERE id = $1',
            [pack.uploadId],
        );
        expect(owners.rows).toEqual([
            { api_key_id: keyIds.publisher, user_id: null },
        ]);

        release = await putAndFinish(again.release, pack, fileFor('Pack'));
        expect(buildOf(release, 'Pack')).toMatchObject({
            uploaded: true,
            sha256: sha256(fileFor('Pack')),
        });
        expect(buildOf(release, 'Lite').uploaded).toBe(false);

        // Only the build still unverified gets an upload
        const resumed = await call<CiReleaseResponse>(
            'publisher',
            'POST',
            '/releases',
            manifest(),
            200,
            IDEMPOTENCY,
        );
        expect(resumed.uploads.map((u) => u.name)).toEqual(['Lite']);
        release = await putAndFinish(
            resumed.release,
            resumed.uploads[0]!,
            fileFor('Lite'),
        );
        expect(release.builds.every((b) => b.uploaded)).toBe(true);

        const pending = await owner.query(
            'SELECT 1 FROM admin.storage_uploads WHERE api_key_id = $1',
            [keyIds.publisher],
        );
        expect(pending.rowCount).toBe(0);
    });

    it('re-opens only the build a PUT changed', async () => {
        const { changelog } = manifest();
        const replaced = await call<CiReleaseResponse>(
            'publisher',
            'PUT',
            `/releases/${release.id}`,
            {
                changelog,
                builds: [manifestBuild('Pack'), manifestBuild('Lite', 2)],
            },
            200,
        );
        expect(buildOf(replaced.release, 'Pack').uploaded).toBe(true);
        expect(buildOf(replaced.release, 'Lite').uploaded).toBe(false);
        expect(replaced.uploads.map((u) => u.name)).toEqual(['Lite']);

        release = await putAndFinish(
            replaced.release,
            replaced.uploads[0]!,
            fileFor('Lite', 2),
        );
        expect(buildOf(release, 'Lite')).toMatchObject({
            uploaded: true,
            sha256: sha256(fileFor('Lite', 2)),
        });
    });

    it('publishes today with no labels and copies the files to the CDN', async () => {
        const published = await call<ReleaseResponse>(
            'publisher',
            'POST',
            `/releases/${release.id}/publish`,
            undefined,
            200,
        );
        expect(published).toMatchObject({
            state: 'published',
            publishDate: today,
            labels: [],
        });
        const revisions: Record<string, number> = { Pack: 1, Lite: 2 };
        for (const build of published.builds) {
            expect(build.published).toBe(true);
            expect(build.cdnPath).toMatch(new RegExp(`^${CDN_PREFIX}beta/`));
            expect(objects.get(`downloads/${build.cdnPath}`)?.bytes).toEqual(
                fileFor(build.buildKey, revisions[build.buildKey]),
            );
        }
        release = published;
    });

    it('refuses to create the published version again, and reads the release', async () => {
        const refused = await call<CiErrorResponse>(
            'publisher',
            'POST',
            '/releases',
            manifest(),
            409,
            IDEMPOTENCY,
        );
        expect(refused.code).toBe('release_exists');

        const read = await call<ReleaseResponse>(
            'publisher',
            'GET',
            `/releases/${release.id}`,
            undefined,
            200,
        );
        expect(read).toMatchObject({ id: release.id, state: 'published' });
    });

    it("keeps another key out of the first key's release", async () => {
        const publish = await send(
            'drafter',
            'POST',
            `/releases/${release.id}/publish`,
        );
        expect(publish.status).toBe(401);
        expect(await publish.json()).toEqual({ error: 'invalid_key' });

        const read = await send('drafter', 'GET', `/releases/${release.id}`);
        expect(read.status).toBe(404);

        const taken = await call<CiErrorResponse>(
            'drafter',
            'POST',
            '/releases',
            manifest(),
            409,
            { 'Idempotency-Key': 'e2e/other@v1.0.0' },
        );
        expect(taken.code).toBe('release_exists');
    });

    it('refuses a revoked key, and a branch the key may not write', async () => {
        const revoked = await send('revoked', 'GET', '/whoami');
        expect(revoked.status).toBe(401);
        expect(await revoked.json()).toEqual({ error: 'invalid_key' });

        const branch = await call<CiErrorResponse>(
            'stable',
            'POST',
            '/releases',
            manifest(),
            403,
            { 'Idempotency-Key': 'e2e/stable@v1.0.0' },
        );
        expect(branch.code).toBe('branch_not_allowed');
    });

    it('never records a token in the audit', async () => {
        const { rows } = await owner.query<{ entry: string }>(
            `SELECT row_to_json(a)::text AS entry FROM admin.audit_log a
             WHERE username LIKE $1`,
            [`ci:${SLUG}/%`],
        );
        expect(rows.length).toBeGreaterThan(5);
        for (const { entry } of rows) {
            for (const token of Object.values(tokens)) {
                expect(entry).not.toContain(token);
                expect(entry).not.toContain(token.slice(-43));
            }
        }
    });
});
