// End-to-end spec for scripts/ci-publish.mjs: the script's `ciPublish` talks to the real app
// (through `app.request`) with a freshly minted key on a throwaway project, against a real
// PostgreSQL and an in-memory bucket. The upload PUTs go to the bucket, as in ci.flow.db.test.ts.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does. It makes its own project and key, and removes them afterwards.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { memoryBucket, sha256, stubWorkersGlobals } from '~/test/workers.ts';
import { STORAGE_BUCKET } from '~/v2/admin/constants.ts';
import { ciPublish } from '../../../scripts/ci-publish.mjs';
import { mintApiKey } from './lib/tokens';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];
const ORIGIN = 'https://api.ci-publish.test';
const ACCOUNT_ID = 'e2e-account';

const suffix = randomBytes(4).toString('hex');
const SLUG = `e2e-cipub-${suffix}`;
const CDN_PREFIX = `e2e/cipub-${suffix}/`;

const { bucket, objects } = memoryBucket();
const allow = { limit: async () => ({ success: true }) };
let owner: Client;
let projectId: string;
let lookup: string;
let token: string;
let dir: string;
let env: Record<string, unknown>;
let restoreGlobals: () => void;

const files = {
    Pack: new TextEncoder().encode(`pack ${'x'.repeat(100)}`),
    Lite: new TextEncoder().encode(`lite ${'y'.repeat(50)}`),
};

function asAdminApi(url: string): string {
    const admin = new URL(url);
    admin.searchParams.set('options', '-c role=sedaia_admin_api');
    return admin.toString();
}

/** Routes the script's requests: the API to the app, upload PUTs to the in-memory bucket. */
const routed = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.origin === ORIGIN) {
        return createApp().request(url.pathname, init, env as unknown as Env);
    }
    const prefix = `/${STORAGE_BUCKET}/`;
    expect(url.host).toBe(`${ACCOUNT_ID}.r2.cloudflarestorage.com`);
    expect(init.method).toBe('PUT');
    objects.set(decodeURIComponent(url.pathname.slice(prefix.length)), {
        bytes: new Uint8Array(init.body as Buffer),
        contentType: new Headers(init.headers).get('Content-Type') ?? undefined,
    });
    return new Response(null, { status: 200 });
}) as typeof fetch;

beforeAll(async () => {
    if (!DATABASE_URL) return;
    if (!LOCAL_HOSTS.includes(new URL(DATABASE_URL).hostname)) {
        throw new Error('TEST_DATABASE_URL must point at a local database');
    }
    restoreGlobals = stubWorkersGlobals();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    owner = new Client({ connectionString: DATABASE_URL });
    await owner.connect();
    const project = await owner.query<{ id: string }>(
        `INSERT INTO release_projects
             (slug, name, cdn_prefix, multi_build, version_folders, file_name_template)
         VALUES ($1, 'E2E CI publish', $2, TRUE, TRUE, '{build}.blend')
         RETURNING id`,
        [SLUG, CDN_PREFIX],
    );
    projectId = project.rows[0]!.id;
    await owner.query(
        `INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
         VALUES ($1, 'beta', 'B', 'Previews', 0)`,
        [projectId],
    );
    const minted = await mintApiKey();
    token = minted.token;
    lookup = minted.lookup;
    await owner.query(
        `INSERT INTO admin.api_keys
             (lookup, secret_hash, project_id, name, scope, branches, expires_at)
         VALUES ($1, $2, $3, 'Script', 'publish', '{}', now() + interval '1 day')`,
        [lookup, Buffer.from(minted.hash), projectId],
    );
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
    dir = await mkdtemp(join(tmpdir(), 'ci-publish-db-'));
    for (const [name, bytes] of Object.entries(files)) {
        await writeFile(join(dir, `${name}.blend`), bytes);
    }
});

afterAll(async () => {
    if (!owner) return;
    try {
        await rm(dir, { recursive: true, force: true });
        await owner.query(
            `DELETE FROM admin.audit_log
             WHERE username LIKE $1 OR details->>'lookup' = $2`,
            [`ci:${SLUG}/%`, lookup],
        );
        if (projectId) {
            await owner.query(
                `DELETE FROM admin.storage_uploads
                 WHERE api_key_id IN (SELECT id FROM admin.api_keys WHERE project_id = $1)`,
                [projectId],
            );
            await owner.query('DELETE FROM releases WHERE project_id = $1', [
                projectId,
            ]);
            await owner.query(
                'DELETE FROM admin.api_keys WHERE project_id = $1',
                [projectId],
            );
            await owner.query(
                'DELETE FROM release_branches WHERE project_id = $1',
                [projectId],
            );
            await owner.query('DELETE FROM release_projects WHERE id = $1', [
                projectId,
            ]);
        }
    } finally {
        await owner.end();
        restoreGlobals();
        vi.restoreAllMocks();
    }
});

/** Reads a release through the app with the key's token. */
async function fetchRelease(id: string) {
    const res = await createApp().request(
        `/v2/ci/releases/${id}`,
        { headers: { Authorization: `Bearer ${token}` } },
        env as unknown as Env,
    );
    return (await res.json()) as {
        state: string;
        builds: {
            buildKey: string;
            uploaded: boolean;
            sha256: string | null;
        }[];
    };
}

describe.skipIf(!DATABASE_URL)('ci-publish.mjs against the app', () => {
    const run = (publish: boolean) =>
        ciPublish({
            apiUrl: ORIGIN,
            token,
            project: SLUG,
            baseDir: dir,
            idempotencyKey: `e2e/${SLUG}@1.0.0`,
            publish,
            fetch: routed,
            logger: { info: () => {}, warn: () => {} },
            sleep: async () => {},
            manifest: {
                branch: 'beta',
                version: '1.0.0',
                changelog: '## Added\n\n- Everything',
                builds: [
                    {
                        name: 'Pack',
                        fileName: 'E2E.Pack.blend',
                        contentType: 'application/x-blender',
                        path: 'Pack.blend',
                    },
                    {
                        name: 'Lite',
                        fileName: 'E2E.Lite.blend',
                        contentType: 'application/x-blender',
                        path: 'Lite.blend',
                    },
                ],
            },
        });

    it('leaves a verified draft when publishing is not asked for, and resumes it', async () => {
        const first = await run(false);
        expect(first).toMatchObject({ state: 'draft', published: false });

        const draft = await fetchRelease(first.id);
        expect(draft.state).toBe('draft');
        expect(draft.builds.every((b) => b.uploaded)).toBe(true);

        // A re-run with the same key resumes the same draft: nothing left to upload
        const again = await run(false);
        expect(again.id).toBe(first.id);
    });

    it('publishes the release with every build verified', async () => {
        const result = await run(true);
        expect(result).toMatchObject({ state: 'published', published: true });

        const release = await fetchRelease(result.id);
        expect(release.state).toBe('published');
        expect(release.builds).toHaveLength(2);
        for (const build of release.builds) {
            expect(build.uploaded).toBe(true);
            expect(build.sha256).toBe(
                sha256(files[build.buildKey as keyof typeof files]),
            );
        }
    });
});
