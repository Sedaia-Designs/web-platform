// Specs for publishing under /v2/admin/releases: publish and schedule, per-build publish, and
// unschedule, against an in-memory bucket.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { sha256, stubWorkersGlobals } from '~/test/workers.ts';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import { cdnPath } from './files.ts';
import {
    catalogToday,
    getBuild,
    getRelease,
    lockCdnPaths,
    lockPublishing,
    lockRelease,
    publishBuilds,
    publishRelease,
    setLabels,
    unscheduleRelease,
    type LockedRelease,
} from './sql.ts';
import {
    isProjectManager,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
} from './managers/sql.ts';
import type { ReleaseBuild, ReleaseResponse } from './types.ts';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./managers/sql.ts', () => ({
    isProjectManager: vi.fn(),
    managedProjectIds: vi.fn(),
    projectIdBySlug: vi.fn(),
    releaseProjectId: vi.fn(),
}));
vi.mock('./sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sql.ts')>()),
    catalogToday: vi.fn(),
    getBuild: vi.fn(),
    getRelease: vi.fn(),
    lockCdnPaths: vi.fn(),
    lockPublishing: vi.fn(),
    lockRelease: vi.fn(),
    publishBuilds: vi.fn(),
    publishRelease: vi.fn(),
    setLabels: vi.fn(),
    unscheduleRelease: vi.fn(),
}));

// region Fixtures
const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const RELEASE_ID = '33333333-3333-4333-8333-333333333333';
const PACK_ID = '44444444-4444-4444-8444-444444444444';
const LITE_ID = '55555555-5555-4555-8555-555555555555';
const UPDATED_AT = '2026-12-12T10:00:00.123456+00:00';
const TODAY = '2026-12-12';
/** The hashes of the staged files' text, as their uploads were verified. */
const PACK_HASH = sha256(new TextEncoder().encode('pack'));
const LITE_HASH = sha256(new TextEncoder().encode('lite'));

const PACK_STAGED = `staging/releases/${PACK_ID}/SACR.R7.4.1_Pack.blend`;
const LITE_STAGED = `staging/releases/${LITE_ID}/SACR.R7.4.1_Lite.blend`;
const PACK_PATH =
    'blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1_Pack.blend';
const LITE_PATH =
    'blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1_Lite.blend';
const PACK_CDN = `downloads/${PACK_PATH}`;
const LITE_CDN = `downloads/${LITE_PATH}`;

/** The asset bucket: its objects by key, with their content type. */
let objects: Map<string, { bytes: Uint8Array; contentType?: string }>;
const bucket = { head: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() };

let env: Record<string, unknown>;
let restoreGlobals: () => void;
let token: string;

function stage(key: string, text = key) {
    objects.set(key, { bytes: new TextEncoder().encode(text) });
}

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    restoreGlobals = stubWorkersGlobals();

    objects = new Map();
    bucket.head.mockImplementation(async (key: string) =>
        objects.has(key) ? { key } : null,
    );
    bucket.get.mockImplementation(async (key: string) => {
        const object = objects.get(key);
        if (!object) return null;
        return {
            key,
            size: object.bytes.byteLength,
            httpMetadata: { contentType: object.contentType },
            body: new ReadableStream({
                start(controller) {
                    controller.enqueue(object.bytes);
                    controller.close();
                },
            }),
        };
    });
    bucket.put.mockImplementation(
        async (
            key: string,
            body: ReadableStream<Uint8Array>,
            options: { httpMetadata?: { contentType?: string } },
        ) => {
            const bytes = new Uint8Array(
                await new Response(body).arrayBuffer(),
            );
            objects.set(key, {
                bytes,
                contentType: options.httpMetadata?.contentType,
            });
        },
    );
    bucket.delete.mockImplementation(async (keys: string | string[]) => {
        for (const key of [keys].flat()) objects.delete(key);
    });
    env = { ASSETS_BUCKET: bucket };

    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    // Everyone manages the project unless a spec says otherwise
    vi.mocked(isProjectManager).mockResolvedValue(true);
    vi.mocked(managedProjectIds).mockResolvedValue([PROJECT_ID]);
    vi.mocked(projectIdBySlug).mockResolvedValue(PROJECT_ID);
    vi.mocked(releaseProjectId).mockResolvedValue(PROJECT_ID);
    vi.mocked(getSession).mockImplementation(async () => session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(lockPublishing).mockResolvedValue(true);
    vi.mocked(catalogToday).mockResolvedValue(TODAY);
    vi.mocked(setLabels).mockResolvedValue({});
    ({ token } = await newSessionToken());
});

afterEach(() => {
    vi.restoreAllMocks();
    restoreGlobals();
});

function session(): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        role: 'user',
        avatar_key: null,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date(Date.now() + 4 * 60 * 60_000),
        idle_expires_at: new Date(Date.now() + 15 * 60_000),
        elevated_until: null,
        elevated: false,
    };
}

function build(overrides: Partial<ReleaseBuild> = {}): ReleaseBuild {
    return {
        id: PACK_ID,
        buildKey: 'Pack',
        label: 'Pack',
        fileName: 'SACR.R7.4.1_Pack.blend',
        sizeBytes: 100,
        uploaded: true,
        published: false,
        deleteAfter: null,
        notes: null,
        sha256: PACK_HASH,
        contentType: 'application/x-blender',
        uploadedAt: UPDATED_AT,
        cdnPath: null,
        publishedAt: null,
        updatedAt: UPDATED_AT,
        ...overrides,
    };
}

const lite = (overrides: Partial<ReleaseBuild> = {}) =>
    build({
        id: LITE_ID,
        buildKey: 'Lite',
        label: 'Lite',
        fileName: 'SACR.R7.4.1_Lite.blend',
        sha256: LITE_HASH,
        ...overrides,
    });

function release(overrides: Partial<ReleaseResponse> = {}): ReleaseResponse {
    return {
        id: RELEASE_ID,
        projectSlug: 'sakura-character-rig',
        branchKey: 'release',
        version: '7.4.1',
        displayVersion: 'R7.4.1',
        major: 'R7',
        state: 'draft',
        publishDate: null,
        undated: false,
        hidden: false,
        labels: [],
        listingVersions: [],
        builds: [build(), lite()],
        createdByApiKey: null,
        updatedAt: UPDATED_AT,
        deleteAfter: null,
        productName: null,
        requiresVersion: null,
        requiresVersionBasis: null,
        license: null,
        changelog: '',
        notes: '',
        gitTag: 'v7.4.1',
        createdAt: UPDATED_AT,
        ...overrides,
    };
}

function locked(
    overrides: Partial<ReleaseResponse> = {},
    current = true,
): LockedRelease {
    return {
        release: release(overrides),
        projectId: PROJECT_ID,
        current,
        branches: [
            { key: 'release', prefix: 'R', description: '' },
            { key: 'beta', prefix: 'B', description: '' },
        ],
        multiBuild: true,
        cdnPrefix: 'blender/sakura-character-rig/',
        versionFolders: true,
    };
}

/** A Postgres error as `pg` throws it. */
function pgError(code: string, constraint: string) {
    return Object.assign(new Error('violates constraint'), {
        code,
        constraint,
    });
}

function send(method: string, path: string, body?: unknown) {
    return createApp().request(
        `/v2/admin/releases${path}`,
        {
            method,
            headers: {
                Origin: ORIGIN,
                Cookie: `${COOKIE}=${token}`,
                'Content-Type': 'application/json',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        },
        env as unknown as Env,
    );
}

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}
// endregion

describe('cdnPath', () => {
    it('puts a version folder under the major only when the project has them', () => {
        expect(
            cdnPath(
                {
                    cdnPrefix: 'blender/sakura-character-rig/',
                    versionFolders: true,
                },
                { key: 'beta', prefix: 'B' },
                '7.5.0',
                'SACR.B7.5.0_RC4.blend',
            ),
        ).toBe(
            'blender/sakura-character-rig/beta/B7/7.5.0/SACR.B7.5.0_RC4.blend',
        );
        expect(
            cdnPath(
                {
                    cdnPrefix: 'jetbrains/blender-pycharm/',
                    versionFolders: false,
                },
                { key: 'beta', prefix: 'B' },
                '1.0.0-beta.3',
                'blender-development-1.0.0-beta.3.zip',
            ),
        ).toBe(
            'jetbrains/blender-pycharm/beta/B1/blender-development-1.0.0-beta.3.zip',
        );
    });
});

describe('POST /{id}/publish', () => {
    const path = `/${RELEASE_ID}/publish`;

    beforeEach(() => {
        stage(PACK_STAGED, 'pack');
        stage(LITE_STAGED, 'lite');
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getRelease).mockResolvedValue(
            release({ state: 'published', publishDate: TODAY }),
        );
    });

    it('copies every build to its CDN path, saves the release and clears staging', async () => {
        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ state: 'published' });
        expect(lockRelease).toHaveBeenCalledWith(db, RELEASE_ID, UPDATED_AT);
        expect(lockCdnPaths).toHaveBeenCalledWith(db, [PACK_PATH, LITE_PATH]);
        expect(publishRelease).toHaveBeenCalledWith(db, RELEASE_ID, TODAY, [
            { id: PACK_ID, cdnPath: PACK_PATH },
            { id: LITE_ID, cdnPath: LITE_PATH },
        ]);
        expect(objects.get(PACK_CDN)).toEqual({
            bytes: new TextEncoder().encode('pack'),
            contentType: 'application/x-blender',
        });
        expect(objects.has(LITE_CDN)).toBe(true);
        expect(objects.has(PACK_STAGED)).toBe(false);
        expect(objects.has(LITE_STAGED)).toBe(false);
        expect(setLabels).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release.publish',
                result: 'success',
                details: {
                    date: TODAY,
                    scheduled: false,
                    paths: [PACK_PATH, LITE_PATH],
                },
            },
        ]);
    });

    it('schedules a later date, audited as release.schedule', async () => {
        const res = await send('POST', path, {
            updatedAt: UPDATED_AT,
            date: '2027-01-05',
        });

        expect(res.status).toBe(200);
        expect(publishRelease).toHaveBeenCalledWith(
            db,
            RELEASE_ID,
            '2027-01-05',
            expect.any(Array),
        );
        // Scheduled files are copied ahead of the date
        expect(objects.has(PACK_CDN)).toBe(true);
        expect(audits()).toMatchObject([
            {
                action: 'release.schedule',
                result: 'success',
                details: { date: '2027-01-05', scheduled: true },
            },
        ]);
    });

    it('sets the labels chosen in the publish dialog in the same transaction', async () => {
        vi.mocked(setLabels).mockResolvedValue({
            latest: '99999999-9999-4999-8999-999999999999',
        });

        const res = await send('POST', path, {
            updatedAt: UPDATED_AT,
            labels: ['latest'],
        });

        expect(res.status).toBe(200);
        expect(setLabels).toHaveBeenCalledWith(
            db,
            {
                id: RELEASE_ID,
                projectId: PROJECT_ID,
                branchKey: 'release',
            },
            ['latest'],
            USER_ID,
        );
        expect(audits()[0]).toMatchObject({
            details: {
                labels: ['latest'],
                movedFrom: { latest: '99999999-9999-4999-8999-999999999999' },
            },
        });
    });

    it('refuses Latest with Deprecated before copying anything', async () => {
        const res = await send('POST', path, {
            updatedAt: UPDATED_AT,
            labels: ['latest', 'deprecated'],
        });

        expect(res.status).toBe(400);
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it('refuses a date in the past', async () => {
        const res = await send('POST', path, {
            updatedAt: UPDATED_AT,
            date: '2026-12-11',
        });

        expect(res.status).toBe(400);
        expect(bucket.put).not.toHaveBeenCalled();
        expect(publishRelease).not.toHaveBeenCalled();
    });

    it('answers 409 not_publishable for builds without a verified upload', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({
                builds: [build(), lite({ uploaded: false, sha256: null })],
            }),
        );

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({
            code: 'not_publishable',
            builds: ['Lite'],
        });
        expect(bucket.put).not.toHaveBeenCalled();
        expect(publishRelease).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release.publish',
                result: 'failure',
                details: { reason: 'not_publishable', builds: ['Lite'] },
            },
        ]);
    });

    it('answers 409 not_publishable for a release without builds', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ builds: [] }));

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({
            code: 'not_publishable',
            builds: [],
        });
    });

    it('leaves out builds scheduled for deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({
                builds: [
                    build(),
                    lite({ uploaded: false, deleteAfter: UPDATED_AT }),
                ],
            }),
        );

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(publishRelease).toHaveBeenCalledWith(db, RELEASE_ID, TODAY, [
            { id: PACK_ID, cdnPath: PACK_PATH },
        ]);
    });

    it('answers 409 object_exists rather than overwrite a published download', async () => {
        objects.set(LITE_CDN, {
            bytes: new TextEncoder().encode('shared already'),
        });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({
            code: 'object_exists',
            paths: [LITE_PATH],
        });
        expect(bucket.put).not.toHaveBeenCalled();
        expect(new TextDecoder().decode(objects.get(LITE_CDN)!.bytes)).toBe(
            'shared already',
        );
        expect(objects.has(PACK_STAGED)).toBe(true);
        expect(publishRelease).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'object_exists' } },
        ]);
    });

    it('removes the copies already made when a copy fails, and answers 502', async () => {
        const put = bucket.put.getMockImplementation()!;
        bucket.put.mockImplementation(async (key: string, ...rest) => {
            if (key === LITE_CDN) throw new Error('R2 put failed');
            return put(key, ...rest);
        });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(502);
        expect(await res.json()).toMatchObject({ code: 'r2_error' });
        expect(bucket.put).toHaveBeenCalledTimes(2);
        expect(objects.has(PACK_CDN)).toBe(false);
        expect(objects.has(LITE_CDN)).toBe(false);
        expect(objects.has(PACK_STAGED)).toBe(true);
        expect(objects.has(LITE_STAGED)).toBe(true);
        expect(publishRelease).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release.publish',
                result: 'failure',
                details: { reason: 'r2_error', message: 'R2 put failed' },
            },
        ]);
    });

    it('refuses with 409 file_changed when a staged file was replaced after verification', async () => {
        // A second PUT through the still-valid upload URL
        stage(LITE_STAGED, 'swapped');

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({
            code: 'file_changed',
            builds: ['Lite'],
        });
        expect(objects.has(PACK_CDN)).toBe(false);
        expect(objects.has(LITE_CDN)).toBe(false);
        expect(objects.has(LITE_STAGED)).toBe(true);
        expect(publishRelease).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release.publish',
                result: 'failure',
                details: {
                    reason: 'file_changed',
                    build: LITE_ID,
                    expected: LITE_HASH,
                    actual: sha256(new TextEncoder().encode('swapped')),
                },
            },
        ]);
    });

    it('removes the copies when saving fails, and answers 409 for a taken path', async () => {
        vi.mocked(publishRelease).mockRejectedValue(
            pgError('23505', 'release_builds_cdn_path_key'),
        );

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(objects.has(PACK_CDN)).toBe(false);
        expect(objects.has(LITE_CDN)).toBe(false);
        expect(objects.has(PACK_STAGED)).toBe(true);
    });

    it('removes the copies when saving throws for another reason', async () => {
        vi.mocked(publishRelease).mockRejectedValue(
            new Error('connection lost'),
        );

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(500);
        expect(objects.has(PACK_CDN)).toBe(false);
        expect(objects.has(PACK_STAGED)).toBe(true);
    });

    it('answers 409 while another publish of the release runs', async () => {
        vi.mocked(lockPublishing).mockResolvedValue(false);

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(lockRelease).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'busy' } },
        ]);
    });

    it('answers 409 stale_row for an out-of-date copy', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({}, false));

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it.each(['published', 'scheduled', 'hidden'] as const)(
        'refuses a release already %s',
        async (state) => {
            vi.mocked(lockRelease).mockResolvedValue(locked({ state }));

            const res = await send('POST', path, { updatedAt: UPDATED_AT });

            expect(res.status).toBe(409);
            expect(bucket.put).not.toHaveBeenCalled();
        },
    );

    it('refuses a release scheduled for deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ state: 'deleting' }));

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it('needs updatedAt', async () => {
        const res = await send('POST', path, {});
        expect(res.status).toBe(400);
        expect(lockPublishing).not.toHaveBeenCalled();
    });
});

describe('POST /{id}/builds/{buildId}/publish', () => {
    const path = `/${RELEASE_ID}/builds/${LITE_ID}/publish`;
    const live = {
        state: 'published' as const,
        publishDate: '2026-12-01',
        builds: [build({ published: true, cdnPath: PACK_PATH }), lite()],
    };

    beforeEach(() => {
        stage(LITE_STAGED, 'lite');
        objects.set(PACK_CDN, { bytes: new TextEncoder().encode('pack') });
        vi.mocked(lockRelease).mockResolvedValue(locked(live));
        vi.mocked(getBuild).mockResolvedValue({
            build: lite(),
            current: true,
        });
        vi.mocked(getRelease).mockResolvedValue(release(live));
    });

    it('publishes one draft build of a live release', async () => {
        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(getBuild).toHaveBeenCalledWith(
            db,
            RELEASE_ID,
            LITE_ID,
            UPDATED_AT,
        );
        expect(lockCdnPaths).toHaveBeenCalledWith(db, [LITE_PATH]);
        expect(publishBuilds).toHaveBeenCalledWith(db, [
            { id: LITE_ID, cdnPath: LITE_PATH },
        ]);
        expect(publishRelease).not.toHaveBeenCalled();
        expect(bucket.put).toHaveBeenCalledTimes(1);
        expect(objects.has(LITE_CDN)).toBe(true);
        expect(objects.has(LITE_STAGED)).toBe(false);
        expect(audits()).toMatchObject([
            {
                action: 'release_build.publish',
                result: 'success',
                details: { buildId: LITE_ID, path: LITE_PATH },
            },
        ]);
    });

    it('refuses a build whose staged file changed after verification', async () => {
        stage(LITE_STAGED, 'swapped');

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'file_changed' });
        expect(objects.has(LITE_CDN)).toBe(false);
        expect(publishBuilds).not.toHaveBeenCalled();
    });

    it('also publishes into a hidden release', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ ...live, state: 'hidden', hidden: true }),
        );

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
    });

    it.each(['draft', 'scheduled'] as const)(
        'refuses a %s release',
        async (state) => {
            vi.mocked(lockRelease).mockResolvedValue(
                locked({ ...live, state }),
            );

            const res = await send('POST', path, { updatedAt: UPDATED_AT });

            expect(res.status).toBe(409);
            expect(bucket.put).not.toHaveBeenCalled();
        },
    );

    it('answers 409 not_publishable before its file is verified', async () => {
        vi.mocked(getBuild).mockResolvedValue({
            build: lite({ uploaded: false, sha256: null }),
            current: true,
        });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({
            code: 'not_publishable',
            builds: ['Lite'],
        });
        expect(publishBuilds).not.toHaveBeenCalled();
    });

    it('refuses a build already published', async () => {
        vi.mocked(getBuild).mockResolvedValue({
            build: lite({ published: true, cdnPath: LITE_PATH }),
            current: true,
        });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(bucket.put).not.toHaveBeenCalled();
    });

    it('answers 409 object_exists for a path that holds a file', async () => {
        objects.set(LITE_CDN, { bytes: new TextEncoder().encode('old') });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'object_exists' });
        expect(new TextDecoder().decode(objects.get(LITE_CDN)!.bytes)).toBe(
            'old',
        );
        expect(publishBuilds).not.toHaveBeenCalled();
    });

    it('answers 409 stale_row for an out-of-date build', async () => {
        vi.mocked(getBuild).mockResolvedValue({
            build: lite(),
            current: false,
        });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
    });
});

describe('POST /{id}/unschedule', () => {
    const path = `/${RELEASE_ID}/unschedule`;
    const scheduled = {
        state: 'scheduled' as const,
        publishDate: '2027-01-05',
        labels: ['latest' as const],
        builds: [
            build({ published: true, cdnPath: PACK_PATH }),
            lite({ published: true, cdnPath: LITE_PATH }),
        ],
    };

    beforeEach(() => {
        objects.set(PACK_CDN, {
            bytes: new TextEncoder().encode('pack'),
            contentType: 'application/x-blender',
        });
        objects.set(LITE_CDN, { bytes: new TextEncoder().encode('lite') });
        vi.mocked(lockRelease).mockResolvedValue(locked(scheduled));
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('moves the files back to staging and makes the release a draft', async () => {
        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ state: 'draft' });
        expect(unscheduleRelease).toHaveBeenCalledWith(db, RELEASE_ID);
        expect(objects.get(PACK_STAGED)).toEqual({
            bytes: new TextEncoder().encode('pack'),
            contentType: 'application/x-blender',
        });
        expect(objects.has(LITE_STAGED)).toBe(true);
        expect(objects.has(PACK_CDN)).toBe(false);
        expect(objects.has(LITE_CDN)).toBe(false);
        expect(audits()).toMatchObject([
            {
                action: 'release.unschedule',
                result: 'success',
                details: {
                    from: '2027-01-05',
                    paths: [PACK_PATH, LITE_PATH],
                    labelsRemoved: ['latest'],
                },
            },
        ]);
    });

    it('leaves the CDN files when a copy back fails, and answers 502', async () => {
        const put = bucket.put.getMockImplementation()!;
        bucket.put.mockImplementation(async (key: string, ...rest) => {
            if (key === LITE_STAGED) throw new Error('R2 put failed');
            return put(key, ...rest);
        });

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(502);
        expect(objects.has(PACK_STAGED)).toBe(false);
        expect(objects.has(PACK_CDN)).toBe(true);
        expect(objects.has(LITE_CDN)).toBe(true);
        expect(unscheduleRelease).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release.unschedule',
                result: 'failure',
                details: { reason: 'r2_error' },
            },
        ]);
    });

    it('removes the staged copies when saving fails', async () => {
        vi.mocked(unscheduleRelease).mockRejectedValue(new Error('lost'));

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(500);
        expect(objects.has(PACK_STAGED)).toBe(false);
        expect(objects.has(PACK_CDN)).toBe(true);
    });

    it.each(['draft', 'published', 'hidden'] as const)(
        'refuses a %s release',
        async (state) => {
            vi.mocked(lockRelease).mockResolvedValue(
                locked({ ...scheduled, state }),
            );

            const res = await send('POST', path, { updatedAt: UPDATED_AT });

            expect(res.status).toBe(409);
            expect(unscheduleRelease).not.toHaveBeenCalled();
            expect(objects.has(PACK_CDN)).toBe(true);
        },
    );

    it('answers 409 stale_row for an out-of-date copy', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked(scheduled, false));

        const res = await send('POST', path, { updatedAt: UPDATED_AT });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
    });
});
