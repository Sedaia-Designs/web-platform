// Specs for scripts/ci-publish.mjs with a scripted fetch: call order, idempotency, resuming,
// retries and what the log may hold. The end-to-end run against the app is ci-publish.db.test.ts.
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    CiPublishError,
    ciPublish,
    type CiPublishOptions,
} from '../../../scripts/ci-publish.mjs';

const TOKEN = 'sedaia_ci_testlookup22_testsecret';
const API = 'https://api.example.test';
const UPLOAD_URL =
    'https://bucket.example.test/staging/pack?X-Amz-Signature=abc123';
const UPLOAD_URL_2 =
    'https://bucket.example.test/staging/lite?X-Amz-Signature=def456';
const RELEASE_ID = '11111111-1111-4111-8111-111111111111';

interface Call {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: string | Uint8Array | undefined;
}

type Handler = (call: Call) => Response | Promise<Response>;

let dir: string;
const PACK = new TextEncoder().encode('pack file contents');
const LITE = new TextEncoder().encode('lite');

beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ci-publish-'));
    await writeFile(join(dir, 'pack.blend'), PACK);
    await writeFile(join(dir, 'lite.blend'), LITE);
});

afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

const sha = (bytes: Uint8Array) =>
    createHash('sha256').update(bytes).digest('hex');

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers },
    });

const whoami = (overrides: Record<string, unknown> = {}) => ({
    name: 'Forgejo',
    scope: 'publish',
    expiresAt: '2027-01-01T00:00:00.000Z',
    target: {
        project: 'demo',
        branches: [{ key: 'beta', prefix: 'B' }],
        fileNameTemplate: null,
        builds: [{ name: 'Pack', label: 'Pack', fileName: 'Pack.blend' }],
    },
    ...overrides,
});

const upload = (name: string, url: string, n: number) => ({
    buildId: `build-${n}`,
    name,
    uploadId: `upload-${n}`,
    url,
    method: 'PUT',
    headers: { 'Content-Type': 'application/x-blender' },
    expiresAt: '2027-01-01T00:00:00.000Z',
});

const draft = (builds = ['Pack', 'Lite']) => ({
    id: RELEASE_ID,
    state: 'draft',
    builds: builds.map((name, i) => ({ id: `build-${i}`, buildKey: name })),
});

/** A fetch that records every call and answers from `handler`. */
function scripted(handler: Handler) {
    const calls: Call[] = [];
    const fake = (async (input: string | URL, init: RequestInit = {}) => {
        const headers = Object.fromEntries(new Headers(init.headers).entries());
        const call: Call = {
            method: init.method ?? 'GET',
            url: String(input),
            headers,
            body: init.body as Call['body'],
        };
        calls.push(call);
        return handler(call);
    }) as typeof fetch;
    return { fetch: fake, calls };
}

/** The API the happy path talks to; each piece can be overridden by `over`. */
function api(
    over: {
        scope?: string;
        uploads?: ReturnType<typeof upload>[];
        post?: Handler;
    } = {},
): Handler {
    return (call) => {
        const path = call.url.replace(API, '');
        if (call.method === 'GET' && path === '/v2/ci/whoami') {
            return json(whoami({ scope: over.scope ?? 'publish' }));
        }
        if (call.method === 'POST' && path === '/v2/ci/releases') {
            if (over.post) return over.post(call);
            return json(
                {
                    release: draft(),
                    uploads: over.uploads ?? [
                        upload('Pack', UPLOAD_URL, 0),
                        upload('Lite', UPLOAD_URL_2, 1),
                    ],
                },
                201,
            );
        }
        if (call.method === 'PUT') return new Response(null, { status: 200 });
        if (path.endsWith('/upload/finish')) return json(draft());
        if (path.endsWith('/publish')) {
            return json({ ...draft(), state: 'published' });
        }
        return json({ code: 'not_found', message: 'No such route' }, 404);
    };
}

function run(
    fetchImpl: typeof fetch,
    over: Partial<CiPublishOptions> = {},
    lines: string[] = [],
    sleeps: number[] = [],
) {
    return ciPublish({
        apiUrl: `${API}/`,
        token: TOKEN,
        project: 'demo',
        baseDir: dir,
        idempotencyKey: 'org/repo@1.0.0',
        manifest: {
            branch: 'beta',
            version: '1.0.0',
            changelog: '## Added\n\n- Things',
            builds: [
                {
                    name: 'Pack',
                    fileName: 'Pack.blend',
                    contentType: 'application/x-blender',
                    path: 'pack.blend',
                },
                {
                    name: 'Lite',
                    fileName: 'Lite.blend',
                    contentType: 'application/x-blender',
                    path: 'lite.blend',
                },
            ],
        },
        fetch: fetchImpl,
        logger: {
            info: (m) => lines.push(m),
            warn: (m) => lines.push(`warning: ${m}`),
        },
        sleep: async (ms) => {
            sleeps.push(ms);
        },
        ...over,
    });
}

const summary = (calls: Call[]) =>
    calls.map((c) => `${c.method} ${c.url.replace(API, '').split('?')[0]}`);

describe('ci-publish', () => {
    it('whoami, create, upload, finish and publish, in that order', async () => {
        const { fetch, calls } = scripted(api());
        const result = await run(fetch, { publish: true });

        expect(summary(calls)).toEqual([
            'GET /v2/ci/whoami',
            'POST /v2/ci/releases',
            'PUT https://bucket.example.test/staging/pack',
            `POST /v2/ci/releases/${RELEASE_ID}/builds/build-0/upload/finish`,
            'PUT https://bucket.example.test/staging/lite',
            `POST /v2/ci/releases/${RELEASE_ID}/builds/build-1/upload/finish`,
            `POST /v2/ci/releases/${RELEASE_ID}/publish`,
        ]);
        expect(result).toEqual({
            id: RELEASE_ID,
            state: 'published',
            published: true,
        });
    });

    it("sends the manifest with the files' own size and hash, and the token only to the API", async () => {
        const { fetch, calls } = scripted(api());
        await run(fetch);

        expect(JSON.parse(calls[1]!.body as string)).toEqual({
            branch: 'beta',
            version: '1.0.0',
            changelog: '## Added\n\n- Things',
            builds: [
                {
                    name: 'Pack',
                    fileName: 'Pack.blend',
                    size: PACK.byteLength,
                    contentType: 'application/x-blender',
                    sha256: sha(PACK),
                },
                {
                    name: 'Lite',
                    fileName: 'Lite.blend',
                    size: LITE.byteLength,
                    contentType: 'application/x-blender',
                    sha256: sha(LITE),
                },
            ],
        });
        for (const call of calls) {
            const isApi = call.url.startsWith(API);
            expect(call.headers['authorization'] !== undefined).toBe(isApi);
            if (isApi) {
                expect(call.headers['authorization']).toBe(`Bearer ${TOKEN}`);
            }
        }
        const put = calls[2]!;
        expect(put.headers['content-type']).toBe('application/x-blender');
        expect(Buffer.from(put.body as Uint8Array).toString()).toBe(
            'pack file contents',
        );
        expect(JSON.parse(calls[3]!.body as string)).toEqual({
            uploadId: 'upload-0',
        });
    });

    it('sends the Idempotency-Key on the release POST', async () => {
        const { fetch, calls } = scripted(api());
        await run(fetch, { idempotencyKey: 'org/repo@2.0.0' });
        expect(calls[1]!.headers['idempotency-key']).toBe('org/repo@2.0.0');
    });

    it('does not publish a draft key, even when asked', async () => {
        const { fetch, calls } = scripted(api({ scope: 'draft' }));
        const lines: string[] = [];
        const result = await run(fetch, { publish: true }, lines);

        expect(summary(calls).some((c) => c.endsWith('/publish'))).toBe(false);
        expect(result).toMatchObject({ state: 'draft', published: false });
        expect(lines.some((l) => l.startsWith('warning: Not publishing'))).toBe(
            true,
        );
    });

    it('does not publish a publish key unless asked', async () => {
        const { fetch, calls } = scripted(api());
        const result = await run(fetch, { publish: false });
        expect(summary(calls).some((c) => c.endsWith('/publish'))).toBe(false);
        expect(result.published).toBe(false);
    });

    it('publishes with no body', async () => {
        const { fetch, calls } = scripted(api());
        await run(fetch, { publish: true });
        const last = calls.at(-1)!;
        expect(last.body).toBeUndefined();
        expect(last.headers['content-type']).toBeUndefined();
    });

    it('uploads only the builds the API still wants on a resumed draft', async () => {
        const { fetch, calls } = scripted(
            api({ uploads: [upload('Lite', UPLOAD_URL_2, 1)] }),
        );
        await run(fetch);
        expect(summary(calls)).toEqual([
            'GET /v2/ci/whoami',
            'POST /v2/ci/releases',
            'PUT https://bucket.example.test/staging/lite',
            `POST /v2/ci/releases/${RELEASE_ID}/builds/build-1/upload/finish`,
        ]);
    });

    it('retries the POST after a 5xx and a network error with the same Idempotency-Key', async () => {
        let attempts = 0;
        const { fetch, calls } = scripted(
            api({
                post: () => {
                    attempts++;
                    if (attempts === 1) {
                        return json({ code: 'r2_error', message: 'x' }, 503);
                    }
                    if (attempts === 2) throw new TypeError('fetch failed');
                    return json({ release: draft(), uploads: [] }, 200);
                },
            }),
        );
        const sleeps: number[] = [];
        await run(fetch, {}, [], sleeps);

        const posts = calls.filter((c) => c.url.endsWith('/v2/ci/releases'));
        expect(posts).toHaveLength(3);
        expect(new Set(posts.map((p) => p.headers['idempotency-key']))).toEqual(
            new Set(['org/repo@1.0.0']),
        );
        expect(sleeps).toEqual([1000, 2000]);
    });

    it('waits the Retry-After of a 429, then retries', async () => {
        let attempts = 0;
        const { fetch, calls } = scripted(
            api({
                post: () => {
                    attempts++;
                    return attempts === 1
                        ? json({ error: 'rate_limited' }, 429, {
                              'Retry-After': '60',
                          })
                        : json({ release: draft(), uploads: [] }, 201);
                },
            }),
        );
        const sleeps: number[] = [];
        await run(fetch, {}, [], sleeps);
        expect(sleeps).toEqual([60_000]);
        expect(
            calls.filter((c) => c.url.endsWith('/v2/ci/releases')),
        ).toHaveLength(2);
    });

    it('reports a 429 that keeps coming as rate_limited', async () => {
        const { fetch } = scripted(() =>
            json({ error: 'Too many requests, try again later' }, 429, {
                'Retry-After': '1',
            }),
        );
        await expect(run(fetch)).rejects.toMatchObject({
            code: 'rate_limited',
            message: 'Too many requests, try again later',
            status: 429,
        });
    });

    it('gives up after the retries and reports the API error', async () => {
        const { fetch, calls } = scripted(
            api({
                post: () =>
                    json({ code: 'r2_error', message: 'Storage is down' }, 502),
            }),
        );
        const failure = await run(fetch).catch((e) => e);
        expect(failure).toBeInstanceOf(CiPublishError);
        expect(failure).toMatchObject({
            code: 'r2_error',
            message: 'Storage is down',
            status: 502,
        });
        expect(
            calls.filter((c) => c.url.endsWith('/v2/ci/releases')),
        ).toHaveLength(4);
    });

    it('does not retry a 4xx', async () => {
        const { fetch, calls } = scripted(
            api({
                post: () =>
                    json(
                        { code: 'release_exists', message: 'Already there' },
                        409,
                    ),
            }),
        );
        const sleeps: number[] = [];
        await expect(run(fetch, {}, [], sleeps)).rejects.toMatchObject({
            code: 'release_exists',
            message: 'Already there',
            status: 409,
        });
        expect(
            calls.filter((c) => c.url.endsWith('/v2/ci/releases')),
        ).toHaveLength(1);
        expect(sleeps).toEqual([]);
    });

    it('stops at whoami when the key is refused', async () => {
        const { fetch, calls } = scripted(() =>
            json({ error: 'invalid_key' }, 401),
        );
        await expect(run(fetch)).rejects.toMatchObject({
            code: 'invalid_key',
            status: 401,
        });
        expect(calls).toHaveLength(1);
    });

    it("refuses another project's key and a branch the key can't write, before creating anything", async () => {
        const { fetch, calls } = scripted(api());
        await expect(run(fetch, { project: 'other' })).rejects.toMatchObject({
            code: 'project_mismatch',
        });
        await expect(
            run(fetch, {
                manifest: {
                    branch: 'stable',
                    version: '1.0.0',
                    builds: [],
                },
            }),
        ).rejects.toMatchObject({ code: 'branch_not_allowed' });
        expect(summary(calls)).toEqual([
            'GET /v2/ci/whoami',
            'GET /v2/ci/whoami',
        ]);
    });

    it("warns about a build the target doesn't list", async () => {
        const { fetch } = scripted(api());
        const lines: string[] = [];
        await run(fetch, {}, lines);
        expect(lines.some((l) => l.startsWith('warning: build Lite isn'))).toBe(
            true,
        );
        expect(lines.some((l) => l.includes('build Pack isn'))).toBe(false);
    });

    it('fails on a missing build file without calling the API', async () => {
        const { fetch, calls } = scripted(api());
        await expect(
            run(fetch, {
                manifest: {
                    branch: 'beta',
                    version: '1.0.0',
                    builds: [
                        {
                            name: 'Pack',
                            fileName: 'Pack.blend',
                            path: 'missing.blend',
                        },
                    ],
                },
            }),
        ).rejects.toMatchObject({ code: 'bad_input' });
        expect(calls).toHaveLength(0);
    });

    it('fails when the upload is refused, without retrying a 4xx', async () => {
        const { fetch, calls } = scripted((call) =>
            call.method === 'PUT'
                ? new Response('denied', { status: 403 })
                : api()(call),
        );
        await expect(run(fetch)).rejects.toMatchObject({
            code: 'upload_failed',
            status: 403,
        });
        expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    });

    it('logs neither the token nor an upload URL, on success or on failure', async () => {
        const secrets = [
            TOKEN,
            `Bearer ${TOKEN}`,
            UPLOAD_URL,
            UPLOAD_URL_2,
            'X-Amz-Signature',
            'bucket.example.test',
        ];
        const lines: string[] = [];
        const { fetch } = scripted(api());
        await run(fetch, { publish: true }, lines);

        let throws = 0;
        const flaky = scripted((call) => {
            if (call.method === 'PUT') {
                throws++;
                throw Object.assign(new TypeError('fetch failed'), {
                    message: `fetch failed ${call.url}`,
                    cause: { code: 'ECONNRESET' },
                });
            }
            return api()(call);
        });
        const failure = await run(flaky.fetch, {}, lines).catch((e) => e);

        expect(throws).toBe(4);
        expect(failure).toMatchObject({ code: 'network_error' });
        const everything = [...lines, failure.message].join('\n');
        for (const secret of secrets) {
            expect(everything).not.toContain(secret);
        }
        expect(everything).toContain('ECONNRESET');
        expect(lines).toContain(`build Pack: ${PACK.byteLength} bytes`);
    });
});
