// End-to-end spec for release management: one release's life through the admin routes, against a
// real PostgreSQL with every migration applied and an in-memory bucket. Each step builds on the
// last, so the steps run in order and share their state.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does against the dev container (`database:dev-migrate`); `test` skips it. It makes its own
// project, account and session, and removes them afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
    ProductCatalog,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';
import { createApp } from '~/app';
import { memoryBucket, sha256, stubWorkersGlobals } from '~/test/workers.ts';
import {
    RELEASE_STAGING_PREFIX,
    SESSION_COOKIE_NAME,
    STORAGE_BUCKET,
} from '~/v2/admin/constants.ts';
import { hashToken, newSessionToken } from '../lib/tokens.ts';
import type {
    ReleaseBuild,
    ReleaseErrorResponse,
    ReleaseProjectResponse,
    ReleaseResponse,
    ReleaseUploadResponse,
} from './types.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const ORIGIN = 'http://localhost:3004';
const ACCOUNT_ID = 'e2e-account';
const CONTENT_TYPE = 'application/x-blender';
const DAY = 24 * 60 * 60_000;

const suffix = randomBytes(4).toString('hex');
const SLUG = `e2e-flow-${suffix}`;
const CDN_PREFIX = `e2e/flow-${suffix}/`;

const { bucket, objects } = memoryBucket();
let owner: Client;
let userId: string;
let token: string;
let env: Record<string, unknown>;
let today: string;
let restoreGlobals: () => void;

/** The admin connection runs as the role production's Hyperdrive uses, so grants are checked. */
function asAdminApi(url: string): string {
    const admin = new URL(url);
    admin.searchParams.set('options', '-c role=sedaia_admin_api');
    return admin.toString();
}

/** Removes everything the run made: the project's rows, then the account, its audit and session. */
async function removeFixtures() {
    await owner.query(
        `DELETE FROM releases
         WHERE project_id IN (SELECT id FROM release_projects WHERE slug = $1)`,
        [SLUG],
    );
    await owner.query(
        `DELETE FROM release_branches
         WHERE project_id IN (SELECT id FROM release_projects WHERE slug = $1)`,
        [SLUG],
    );
    await owner.query('DELETE FROM release_projects WHERE slug = $1', [SLUG]);
    if (userId) {
        await owner.query('DELETE FROM admin.audit_log WHERE user_id = $1', [
            userId,
        ]);
        await owner.query('DELETE FROM admin.users WHERE id = $1', [userId]);
    }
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
    ).rows[0].today;

    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required)
         VALUES ($1, 'E2E Flow', 'unused', 'sudoer', $2, false)
         RETURNING id`,
        [`e2e-${suffix}`, randomBytes(64)],
    );
    userId = rows[0].id;
    ({ token } = await newSessionToken());
    await owner.query(
        `INSERT INTO admin.sessions (token_hash, user_id, stage, absolute_expires_at)
         VALUES ($1, $2, 'authenticated', now() + interval '1 hour')`,
        [await hashToken(token), userId],
    );

    env = {
        HYPERDRIVE: { connectionString: DATABASE_URL },
        HYPERDRIVE_ADMIN: { connectionString: asAdminApi(DATABASE_URL) },
        ASSETS_BUCKET: bucket,
        ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
        R2_ACCESS_KEY_ID: 'e2e-key',
        R2_SECRET_ACCESS_KEY: 'e2e-secret',
        R2_ACCOUNT_ID: ACCOUNT_ID,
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
/** Sends an admin request with the run's session. */
function send(method: string, path: string, body?: unknown) {
    return createApp().request(
        `/v2/admin/releases${path}`,
        {
            method,
            headers: {
                Origin: ORIGIN,
                Cookie: `__Host-${SESSION_COOKIE_NAME}=${token}`,
                'Content-Type': 'application/json',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        },
        env as unknown as Env,
    );
}

/** Sends an admin request and reads its JSON, failing on any other status than `status`. */
async function call<T>(
    method: string,
    path: string,
    body: unknown,
    status = 200,
): Promise<T> {
    const res = await send(method, path, body);
    const text = await res.text();
    expect(res.status, `${method} ${path}: ${text}`).toBe(status);
    return JSON.parse(text) as T;
}

/** Reads the public catalog, as the sites will. */
async function catalog(): Promise<ProductCatalog> {
    const res = await createApp().request(
        `/v2/products/${SLUG}`,
        {},
        env as unknown as Env,
    );
    expect(res.status).toBe(200);
    return (await res.json()) as ProductCatalog;
}

/** The public catalog's beta releases, by display version. */
async function betaReleases(): Promise<Map<string, ProductRelease>> {
    const beta = (await catalog()).branches.find((b) => b.key === 'beta')!;
    return new Map(beta.releases.map((r) => [r.displayVersion, r]));
}

/** The public `latest` answer's display version for the beta branch. */
async function latestBeta(): Promise<string> {
    const res = await createApp().request(
        `/v2/products/${SLUG}/beta/latest`,
        {},
        env as unknown as Env,
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as ProductRelease).displayVersion;
}

const buildOf = (release: ReleaseResponse, key: string): ReleaseBuild =>
    release.builds.find((b) => b.buildKey === key)!;

const keysUnder = (prefix: string) =>
    [...objects.keys()].filter((key) => key.startsWith(prefix)).sort();

/** A build's file contents: distinct per build, so a mixed-up copy shows. */
const fileFor = (name: string) =>
    new TextEncoder().encode(`${name} ${'x'.repeat(64)}`);

/**
 * Starts an upload for a build and `PUT`s `sent` where the presigned URL points, as the browser
 * does, after checking the URL is signed for the build's staging key. `declared` is what the
 * browser hashed; `sent` is what reaches the bucket (`null` for nothing).
 *
 * @return The finish request's response.
 */
async function upload(
    releaseId: string,
    build: ReleaseBuild,
    declared: Uint8Array,
    sent: Uint8Array | null = declared,
): Promise<Response> {
    const started = await call<ReleaseUploadResponse>(
        'POST',
        `/${releaseId}/builds/${build.id}/upload`,
        {
            size: declared.byteLength,
            contentType: CONTENT_TYPE,
            sha256: sha256(declared),
        },
    );
    expect(buildOf(started.release, build.buildKey).uploaded).toBe(false);

    const url = new URL(started.upload.url);
    const key = `${RELEASE_STAGING_PREFIX}${build.id}/${build.fileName}`;
    expect(url.host).toBe(`${ACCOUNT_ID}.r2.cloudflarestorage.com`);
    expect(url.pathname).toBe(`/${STORAGE_BUCKET}/${key}`);
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(started.upload.headers['Content-Type']).toBe(CONTENT_TYPE);

    if (sent) {
        objects.set(key, { bytes: sent, contentType: CONTENT_TYPE });
    }
    return send('POST', `/${releaseId}/builds/${build.id}/upload/finish`, {
        uploadId: started.upload.id,
    });
}

/** Uploads a build's file and expects it verified. */
async function uploadVerified(
    releaseId: string,
    build: ReleaseBuild,
): Promise<ReleaseResponse> {
    const res = await upload(releaseId, build, fileFor(build.fileName));
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as ReleaseResponse;
}

/** The release's audit actions this run recorded, oldest first, as `action:result`. */
async function auditTrail(): Promise<string[]> {
    const { rows } = await owner.query<{ entry: string }>(
        `SELECT action || ':' || result AS entry FROM admin.audit_log
         WHERE user_id = $1 ORDER BY id`,
        [userId],
    );
    return rows.map((row) => row.entry);
}
// endregion

describe.skipIf(!DATABASE_URL)('release management, end to end', () => {
    let first: ReleaseResponse;
    let second: ReleaseResponse;

    it('creates a multi-build project with a draft release and adds a build', async () => {
        const project = await call<ReleaseProjectResponse>(
            'POST',
            '/projects',
            {
                slug: SLUG,
                name: 'E2E Flow',
                cdnPrefix: CDN_PREFIX,
                multiBuild: true,
                versionFolders: true,
                targetSoftware: 'Blender',
                repositoryUrl: null,
                gitTagFormat: 'v{version}',
                fileNameTemplate: null,
                changelogPresets: ['Added', 'Fixed'],
                branches: [
                    { key: 'release', prefix: 'R', description: 'Stable' },
                    { key: 'beta', prefix: 'B', description: 'Previews' },
                ],
            },
            201,
        );
        expect(project).toMatchObject({ slug: SLUG, published: false });

        first = await call<ReleaseResponse>(
            'POST',
            `/projects/${SLUG}/releases`,
            {
                branchKey: 'beta',
                version: 'B1.0.0',
                changelog: '## Added\n\n- Everything',
                builds: [
                    {
                        buildKey: 'Pack',
                        label: 'Pack',
                        fileName: 'E2E.B1.0.0_Pack.blend',
                    },
                    {
                        buildKey: 'Lite',
                        label: 'Lite',
                        fileName: 'E2E.B1.0.0_Lite.blend',
                    },
                ],
            },
            201,
        );
        expect(first).toMatchObject({
            projectSlug: SLUG,
            branchKey: 'beta',
            version: '1.0.0',
            displayVersion: 'B1.0.0',
            major: 'B1',
            state: 'draft',
            publishDate: null,
            gitTag: 'v1.0.0',
        });

        first = await call<ReleaseResponse>(
            'POST',
            `/${first.id}/builds`,
            {
                buildKey: 'RC1',
                label: 'RC1',
                fileName: 'E2E.B1.0.0_RC1.blend',
            },
            201,
        );
        expect(first.builds.map((b) => b.buildKey)).toEqual([
            'Pack',
            'Lite',
            'RC1',
        ]);
        expect(first.builds.every((b) => !b.uploaded && !b.published)).toBe(
            true,
        );
    });

    it('refuses to publish while any build lacks a verified file', async () => {
        const refusal = await call<ReleaseErrorResponse>(
            'POST',
            `/${first.id}/publish`,
            { updatedAt: first.updatedAt, labels: ['latest'] },
            409,
        );
        expect(refusal.code).toBe('not_publishable');
        expect([...(refusal.builds ?? [])].sort()).toEqual([
            'Lite',
            'Pack',
            'RC1',
        ]);
        expect(keysUnder('downloads/')).toEqual([]);
    });

    it('refuses a missing, short or mismatched upload and removes it', async () => {
        const pack = buildOf(first, 'Pack');
        const lite = buildOf(first, 'Lite');
        const rc1 = buildOf(first, 'RC1');

        const missing = await upload(first.id, pack, fileFor('pack'), null);
        expect(missing.status).toBe(422);
        expect(await missing.json()).toMatchObject({ code: 'object_missing' });

        const declared = fileFor('lite');
        const short = await upload(
            first.id,
            lite,
            declared,
            declared.slice(0, 10),
        );
        expect(short.status).toBe(422);
        expect(await short.json()).toMatchObject({
            code: 'size_mismatch',
            expected: declared.byteLength,
            actual: 10,
        });

        const wanted = fileFor('rc1');
        const other = fileFor('rc!');
        const mismatched = await upload(first.id, rc1, wanted, other);
        expect(mismatched.status).toBe(422);
        expect(await mismatched.json()).toMatchObject({
            code: 'hash_mismatch',
            expected: sha256(wanted),
            actual: sha256(other),
        });

        expect(keysUnder(RELEASE_STAGING_PREFIX)).toEqual([]);
        const pending = await owner.query(
            'SELECT 1 FROM admin.storage_uploads WHERE user_id = $1',
            [userId],
        );
        expect(pending.rowCount).toBe(0);
    });

    it('verifies each upload and stores its size, hash and type', async () => {
        for (const key of ['Pack', 'Lite', 'RC1']) {
            first = await uploadVerified(first.id, buildOf(first, key));
        }
        for (const build of first.builds) {
            const bytes = fileFor(build.fileName);
            expect(build).toMatchObject({
                uploaded: true,
                published: false,
                sizeBytes: bytes.byteLength,
                sha256: sha256(bytes),
                contentType: CONTENT_TYPE,
                cdnPath: null,
            });
        }
        expect(keysUnder(RELEASE_STAGING_PREFIX)).toHaveLength(3);

        const pack = buildOf(first, 'Pack');
        const res = await send('GET', `/${first.id}/builds/${pack.id}/file`);
        expect(res.status).toBe(200);
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(
            fileFor(pack.fileName),
        );

        const pending = await owner.query(
            'SELECT 1 FROM admin.storage_uploads WHERE user_id = $1',
            [userId],
        );
        expect(pending.rowCount).toBe(0);
    });

    it('publishes the release as Latest, copying every build to the CDN', async () => {
        first = await call<ReleaseResponse>('POST', `/${first.id}/publish`, {
            updatedAt: first.updatedAt,
            labels: ['latest'],
        });
        expect(first).toMatchObject({
            state: 'published',
            publishDate: today,
            labels: ['latest'],
        });
        for (const build of first.builds) {
            const path = `${CDN_PREFIX}beta/B1/1.0.0/${build.fileName}`;
            expect(build).toMatchObject({ published: true, cdnPath: path });
            expect(objects.get(`downloads/${path}`)?.bytes).toEqual(
                fileFor(build.fileName),
            );
        }
        expect(keysUnder(RELEASE_STAGING_PREFIX)).toEqual([]);

        const releases = await betaReleases();
        expect([...releases.keys()]).toEqual(['B1.0.0']);
        expect(releases.get('B1.0.0')).toMatchObject({
            publishDate: today,
            labels: ['latest'],
            changelog: '## Added\n\n- Everything',
            builds: first.builds.map((b) => ({
                buildKey: b.buildKey,
                fileName: b.fileName,
                path: b.cdnPath,
                sha256: b.sha256,
                sizeBytes: b.sizeBytes,
            })),
        });
        expect(await latestBeta()).toBe('B1.0.0');
    });

    it('adds an RC build to the live release and publishes it on its own', async () => {
        const before = first.builds;
        first = await call<ReleaseResponse>(
            'POST',
            `/${first.id}/builds`,
            {
                buildKey: 'RC2',
                label: 'RC2',
                fileName: 'E2E.B1.0.0_RC2.blend',
            },
            201,
        );
        expect(first.state).toBe('published');
        expect(buildOf(first, 'RC2')).toMatchObject({
            published: false,
            uploaded: false,
        });
        expect((await betaReleases()).get('B1.0.0')!.builds).toHaveLength(3);

        first = await uploadVerified(first.id, buildOf(first, 'RC2'));
        const rc2 = buildOf(first, 'RC2');
        first = await call<ReleaseResponse>(
            'POST',
            `/${first.id}/builds/${rc2.id}/publish`,
            { updatedAt: rc2.updatedAt },
        );

        const path = `${CDN_PREFIX}beta/B1/1.0.0/E2E.B1.0.0_RC2.blend`;
        expect(buildOf(first, 'RC2')).toMatchObject({
            published: true,
            cdnPath: path,
        });
        expect(objects.get(`downloads/${path}`)?.bytes).toEqual(
            fileFor(rc2.fileName),
        );
        for (const build of before) {
            expect(buildOf(first, build.buildKey)).toMatchObject({
                publishedAt: build.publishedAt,
                cdnPath: build.cdnPath,
            });
        }
        expect(
            (await betaReleases()).get('B1.0.0')!.builds.map((b) => b.buildKey),
        ).toEqual(['Pack', 'Lite', 'RC1', 'RC2']);
        expect(keysUnder(RELEASE_STAGING_PREFIX)).toEqual([]);
    });

    it('moves Latest to a newer release as it publishes, and back by setting labels', async () => {
        second = await call<ReleaseResponse>(
            'POST',
            `/projects/${SLUG}/releases`,
            {
                branchKey: 'beta',
                version: '1.1.0',
                builds: [
                    {
                        buildKey: 'Pack',
                        label: 'Pack',
                        fileName: 'E2E.B1.1.0_Pack.blend',
                    },
                ],
            },
            201,
        );
        second = await uploadVerified(second.id, buildOf(second, 'Pack'));
        second = await call<ReleaseResponse>('POST', `/${second.id}/publish`, {
            updatedAt: second.updatedAt,
            labels: ['latest'],
        });
        expect(second.labels).toEqual(['latest']);

        first = await call<ReleaseResponse>('GET', `/${first.id}`, undefined);
        expect(first.labels).toEqual([]);
        const releases = await betaReleases();
        expect([...releases.keys()]).toEqual(['B1.1.0', 'B1.0.0']);
        expect(releases.get('B1.0.0')!.labels).toEqual([]);
        expect(await latestBeta()).toBe('B1.1.0');

        first = await call<ReleaseResponse>('PUT', `/${first.id}/labels`, {
            labels: ['latest'],
        });
        expect(first.labels).toEqual(['latest']);
        second = await call<ReleaseResponse>('GET', `/${second.id}`, undefined);
        expect(second.labels).toEqual([]);
        expect(await latestBeta()).toBe('B1.0.0');
    });

    it('deletes a draft build at once, and schedules and restores a published one', async () => {
        first = await call<ReleaseResponse>(
            'POST',
            `/${first.id}/builds`,
            {
                buildKey: 'Scrap',
                label: 'Scrap',
                fileName: 'E2E.B1.0.0_Scrap.blend',
            },
            201,
        );
        first = await uploadVerified(first.id, buildOf(first, 'Scrap'));
        const scrap = buildOf(first, 'Scrap');
        expect(keysUnder(`${RELEASE_STAGING_PREFIX}${scrap.id}/`)).toHaveLength(
            1,
        );

        first = await call<ReleaseResponse>(
            'DELETE',
            `/${first.id}/builds/${scrap.id}`,
            { updatedAt: scrap.updatedAt },
        );
        expect(first.builds.map((b) => b.buildKey)).not.toContain('Scrap');
        expect(keysUnder(`${RELEASE_STAGING_PREFIX}${scrap.id}/`)).toEqual([]);

        const rc2 = buildOf(first, 'RC2');
        first = await call<ReleaseResponse>(
            'DELETE',
            `/${first.id}/builds/${rc2.id}`,
            { updatedAt: rc2.updatedAt },
        );
        const scheduled = buildOf(first, 'RC2');
        const grace = Date.parse(scheduled.deleteAfter!) - Date.now();
        expect(grace).toBeGreaterThan(7 * DAY - 60_000);
        expect(grace).toBeLessThanOrEqual(7 * DAY);
        expect(objects.has(`downloads/${rc2.cdnPath}`)).toBe(true);
        expect(
            (await betaReleases()).get('B1.0.0')!.builds.map((b) => b.buildKey),
        ).toEqual(['Pack', 'Lite', 'RC1']);

        first = await call<ReleaseResponse>(
            'POST',
            `/${first.id}/builds/${rc2.id}/restore`,
            { updatedAt: scheduled.updatedAt },
        );
        expect(buildOf(first, 'RC2').deleteAfter).toBeNull();
        expect(
            (await betaReleases()).get('B1.0.0')!.builds.map((b) => b.buildKey),
        ).toEqual(['Pack', 'Lite', 'RC1', 'RC2']);
    });

    it('schedules the Latest release for deletion and restores it with its label', async () => {
        first = await call<ReleaseResponse>('DELETE', `/${first.id}`, {
            updatedAt: first.updatedAt,
        });
        const grace = Date.parse(first.deleteAfter!) - Date.now();
        expect(grace).toBeGreaterThan(7 * DAY - 60_000);
        expect(grace).toBeLessThanOrEqual(7 * DAY);
        expect(first.labels).toEqual(['latest']);

        expect([...(await betaReleases()).keys()]).toEqual(['B1.1.0']);
        expect(await latestBeta()).toBe('B1.1.0');
        for (const build of first.builds) {
            expect(objects.has(`downloads/${build.cdnPath}`)).toBe(true);
        }

        first = await call<ReleaseResponse>('POST', `/${first.id}/restore`, {
            updatedAt: first.updatedAt,
        });
        expect(first).toMatchObject({
            deleteAfter: null,
            state: 'published',
            labels: ['latest'],
        });
        expect([...(await betaReleases()).keys()]).toEqual([
            'B1.1.0',
            'B1.0.0',
        ]);
        expect(await latestBeta()).toBe('B1.0.0');
    });

    it("records a release's version of a listing, and serves it in the catalog", async () => {
        const { rows } = await owner.query<{ id: string }>(
            `INSERT INTO release_listings
                 (project_id, platform, fields, identity, snapshot, page_url, state,
                  synced_at, display_order)
             SELECT id, 'blender-extensions', $2::jsonb, $3, $4::jsonb, $5, 'live', now(), 0
             FROM release_projects WHERE slug = $1
             RETURNING id`,
            [
                SLUG,
                JSON.stringify({ extensionId: `E2E_${suffix}` }),
                `E2E_${suffix}`,
                JSON.stringify({
                    pageUrl: 'https://extensions.blender.org/add-ons/e2e/',
                    name: 'E2E Interfaces',
                    tagline: 'A listing for the end-to-end run',
                    type: 'add-on',
                    blenderVersionMin: '4.2.0',
                    blenderVersionMax: null,
                    license: ['SPDX:GPL-3.0-or-later'],
                    permissions: null,
                    tags: [],
                    blocked: false,
                    archives: [
                        {
                            version: '3.1.0',
                            archiveUrl:
                                'https://extensions.blender.org/download/sha256:98421bd6/e2e.zip',
                            archiveSize: 1,
                            archiveHash: 'sha256:98421bd6',
                            platforms: [],
                        },
                    ],
                }),
                'https://extensions.blender.org/add-ons/e2e/',
            ],
        );
        const listingId = rows[0].id;
        const listingsPath = `/projects/${SLUG}/listings`;
        let listings = await call<{ id: string; updatedAt: string }[]>(
            'GET',
            listingsPath,
            undefined,
        );

        // Without the switch, the listing takes no version of its own
        const refused = await send('PATCH', `/${first.id}`, {
            updatedAt: first.updatedAt,
            listingVersions: [{ listingId, version: '3.1.0' }],
        });
        expect(refused.status).toBe(400);
        expect(first.listingVersions).toEqual([]);

        listings = await call('PATCH', `${listingsPath}/${listingId}`, {
            updatedAt: listings[0].updatedAt,
            perReleaseVersions: true,
        });
        expect(listings[0]).toMatchObject({
            perReleaseVersions: true,
            versionScheme: 'semver',
        });

        const before = first.updatedAt;
        first = await call<ReleaseResponse>('PATCH', `/${first.id}`, {
            updatedAt: first.updatedAt,
            listingVersions: [{ listingId, version: '3.1.0' }],
        });
        expect(first.listingVersions).toEqual([
            { listingId, version: '3.1.0' },
        ]);
        expect(Date.parse(first.updatedAt)).toBeGreaterThan(Date.parse(before));
        expect(
            (
                await call<ReleaseResponse[]>(
                    'GET',
                    `/projects/${SLUG}/releases`,
                    undefined,
                )
            ).find((r) => r.id === first.id)!.listingVersions,
        ).toEqual([{ listingId, version: '3.1.0' }]);
        expect((await betaReleases()).get('B1.0.0')!.listingVersions).toEqual([
            {
                platform: 'blender-extensions',
                identity: `E2E_${suffix}`,
                name: 'E2E Interfaces',
                pageUrl: 'https://extensions.blender.org/add-ons/e2e/',
                version: '3.1.0',
            },
        ]);

        // Under the scheme a version must be semver; a free one takes any text
        const loose = await send('PATCH', `/${first.id}`, {
            updatedAt: first.updatedAt,
            listingVersions: [{ listingId, version: 'v3.1' }],
        });
        expect(loose.status).toBe(400);
        listings = await call('PATCH', `${listingsPath}/${listingId}`, {
            updatedAt: listings[0].updatedAt,
            versionScheme: 'free',
        });
        first = await call<ReleaseResponse>('PATCH', `/${first.id}`, {
            updatedAt: first.updatedAt,
            listingVersions: [{ listingId, version: 'v3.1' }],
        });
        expect(first.listingVersions).toEqual([{ listingId, version: 'v3.1' }]);

        // Switching off keeps the rows but the catalog stops showing them
        listings = await call('PATCH', `${listingsPath}/${listingId}`, {
            updatedAt: listings[0].updatedAt,
            perReleaseVersions: false,
        });
        expect((await betaReleases()).get('B1.0.0')!.listingVersions).toEqual(
            [],
        );
        first = await call<ReleaseResponse>('GET', `/${first.id}`, undefined);
        expect(first.listingVersions).toEqual([{ listingId, version: 'v3.1' }]);

        // A blank version removes the row
        await call('PATCH', `${listingsPath}/${listingId}`, {
            updatedAt: listings[0].updatedAt,
            perReleaseVersions: true,
        });
        first = await call<ReleaseResponse>('PATCH', `/${first.id}`, {
            updatedAt: first.updatedAt,
            listingVersions: [{ listingId, version: '  ' }],
        });
        expect(first.listingVersions).toEqual([]);
        expect((await betaReleases()).get('B1.0.0')!.listingVersions).toEqual(
            [],
        );
    });

    it('audited every step under the session’s account', async () => {
        const trail = await auditTrail();
        expect(trail).toEqual(
            expect.arrayContaining([
                'release_project.create:success',
                'release.create:success',
                'release_build.create:success',
                'release.publish:failure',
                'release_build.upload:failure',
                'release_build.upload:success',
                'release.publish:success',
                'release_build.publish:success',
                'release_label.set:success',
                'release_build.delete:success',
                'release_build.restore:success',
                'release.delete:success',
                'release.restore:success',
                'release_listing.update:success',
            ]),
        );
        expect(
            trail.filter((e) => e === 'release.publish:success'),
        ).toHaveLength(2);
    });
});
