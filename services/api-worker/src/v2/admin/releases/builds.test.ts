// Specs for a release's builds under /v2/admin/releases: build create, edit and order, and the
// presigned upload with its size and hash checks.
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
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
import {
    createRelease,
    deleteUpload,
    getBuild,
    getProject,
    getRelease,
    getUpload,
    insertBuilds,
    lockRelease,
    orderBuilds,
    recordUpload,
    startUpload,
    updateBuild,
    type BuildUpload,
    type LockedRelease,
} from './sql.ts';
import {
    isProjectManager,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
} from './managers/sql.ts';
import type {
    ReleaseBuild,
    ReleaseProjectData,
    ReleaseResponse,
} from './types.ts';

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
    createRelease: vi.fn(),
    deleteUpload: vi.fn(),
    getBuild: vi.fn(),
    getProject: vi.fn(),
    getRelease: vi.fn(),
    getUpload: vi.fn(),
    insertBuilds: vi.fn(),
    lockRelease: vi.fn(),
    orderBuilds: vi.fn(),
    recordUpload: vi.fn(),
    startUpload: vi.fn(),
    updateBuild: vi.fn(),
}));

// region Fixtures
const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const RELEASE_ID = '33333333-3333-4333-8333-333333333333';
const BUILD_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_BUILD_ID = '55555555-5555-4555-8555-555555555555';
const UPLOAD_ID = '66666666-6666-4666-8666-666666666666';
const UPDATED_AT = '2026-12-12T10:00:00.123456+00:00';
const STAGING_KEY = `staging/releases/${BUILD_ID}/SACR.R7.4.1_Pack.blend`;

const FILE = new TextEncoder().encode('a .blend file, in short');
const FILE_HASH = createHash('sha256').update(FILE).digest('hex');

/** The asset bucket, holding whatever `objects` has; set up in `beforeEach`. */
let objects: Map<string, Uint8Array>;
const bucket = { head: vi.fn(), get: vi.fn(), delete: vi.fn() };

let env: Record<string, unknown>;
let token: string;

/** `crypto.DigestStream`, which only the Workers runtime has. */
class TestDigestStream extends WritableStream<Uint8Array> {
    readonly digest: Promise<ArrayBuffer>;

    constructor(algorithm: string) {
        const hash = createHash(algorithm.replace('-', '').toLowerCase());
        let resolve!: (digest: ArrayBuffer) => void;
        const digest = new Promise<ArrayBuffer>((r) => (resolve = r));
        super({
            write: (chunk) => {
                hash.update(chunk);
            },
            close: () => {
                const bytes = hash.digest();
                resolve(
                    bytes.buffer.slice(
                        bytes.byteOffset,
                        bytes.byteOffset + bytes.byteLength,
                    ) as ArrayBuffer,
                );
            },
        });
        this.digest = digest;
    }
}

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Node's global crypto is webcrypto
    Object.defineProperty(webcrypto, 'DigestStream', {
        value: TestDigestStream,
        configurable: true,
    });
    objects = new Map();
    bucket.head.mockImplementation(async (key: string) => {
        const bytes = objects.get(key);
        return bytes ? { key, size: bytes.byteLength } : null;
    });
    bucket.get.mockImplementation(async (key: string) => {
        const bytes = objects.get(key);
        if (!bytes) return null;
        return {
            key,
            size: bytes.byteLength,
            body: new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
            }),
        };
    });
    bucket.delete.mockImplementation(async (key: string) => {
        objects.delete(key);
    });
    env = {
        ASSETS_BUCKET: bucket,
        R2_ACCESS_KEY_ID: 'key-id',
        R2_SECRET_ACCESS_KEY: 'secret',
        R2_ACCOUNT_ID: 'account',
    };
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
    ({ token } = await newSessionToken());
});

afterEach(() => {
    vi.restoreAllMocks();
    delete (webcrypto as { DigestStream?: unknown }).DigestStream;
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
        id: BUILD_ID,
        buildKey: 'Pack',
        label: 'Pack',
        fileName: 'SACR.R7.4.1_Pack.blend',
        sizeBytes: null,
        uploaded: false,
        published: false,
        deleteAfter: null,
        notes: null,
        sha256: null,
        contentType: null,
        uploadedAt: null,
        cdnPath: null,
        publishedAt: null,
        updatedAt: UPDATED_AT,
        ...overrides,
    };
}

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
        builds: [build()],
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
    multiBuild = true,
): LockedRelease {
    return {
        release: release(overrides),
        projectId: PROJECT_ID,
        current: true,
        branches: [{ key: 'release', prefix: 'R', description: '' }],
        multiBuild,
        cdnPrefix: 'blender/sakura-character-rig/',
        versionFolders: true,
    };
}

function project(multiBuild: boolean): ReleaseProjectData {
    return {
        id: PROJECT_ID,
        slug: 'blender-development',
        name: 'Blender Development',
        cdnPrefix: 'jetbrains/blender-pycharm/',
        multiBuild,
        versionFolders: false,
        targetSoftware: null,
        repositoryUrl: null,
        gitTagFormat: 'v{version}',
        fileNameTemplate: null,
        changelogPresets: [],
        updatedAt: UPDATED_AT,
        published: false,
        branches: [
            {
                key: 'beta',
                prefix: 'B',
                description: '',
                latest: null,
                drafts: 0,
                scheduled: 0,
            },
        ],
        listings: [],
    };
}

function upload(overrides: Partial<BuildUpload> = {}): BuildUpload {
    return {
        id: UPLOAD_ID,
        key: STAGING_KEY,
        expectedSize: FILE.byteLength,
        contentType: 'application/x-blender',
        sha256: FILE_HASH,
        expired: false,
        ...overrides,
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

describe('POST /{id}/builds', () => {
    beforeEach(() => {
        vi.mocked(insertBuilds).mockResolvedValue([OTHER_BUILD_ID]);
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('adds a build after the last one and answers 201', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());

        const res = await send('POST', `/${RELEASE_ID}/builds`, {
            buildKey: 'Lite',
            label: ' Lite ',
            fileName: 'SACR.R7.4.1_Lite.blend',
        });

        expect(res.status).toBe(201);
        expect(await res.json()).toEqual(release());
        expect(insertBuilds).toHaveBeenCalledWith(db, RELEASE_ID, [
            {
                build_key: 'Lite',
                label: 'Lite',
                notes: null,
                file_name: 'SACR.R7.4.1_Lite.blend',
            },
        ]);
        expect(audits()).toMatchObject([
            {
                action: 'release_build.create',
                result: 'success',
                details: { id: RELEASE_ID, buildId: OTHER_BUILD_ID },
            },
        ]);
    });

    it("answers 409 for a single-build project's second build, before inserting it", async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({}, false));

        const res = await send('POST', `/${RELEASE_ID}/builds`, {
            label: 'Bundle',
            fileName: 'blender-development-2.zip',
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            code: 'conflict',
            message:
                'This project is single-build, so each release holds one build.',
        });
        expect(insertBuilds).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release_build.create',
                result: 'failure',
                details: { reason: 'single_build' },
            },
        ]);
    });

    it("uses the bundle key for a single-build project's one build", async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ builds: [] }, false));

        const res = await send('POST', `/${RELEASE_ID}/builds`, {
            label: 'Bundle',
            fileName: 'blender-development.zip',
        });

        expect(res.status).toBe(201);
        expect(insertBuilds).toHaveBeenCalledWith(db, RELEASE_ID, [
            expect.objectContaining({ build_key: 'bundle' }),
        ]);
    });

    it('needs a key in a multi-build project', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());

        const res = await send('POST', `/${RELEASE_ID}/builds`, {
            label: 'Lite',
            fileName: 'SACR.R7.4.1_Lite.blend',
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
            code: 'invalid_request',
            message: "buildKey: A multi-build project's builds need a key",
        });
        expect(insertBuilds).not.toHaveBeenCalled();
    });

    it.each(['../x.blend', 'sub/x.blend', 'x y.blend', '.hidden', 'a..b'])(
        'refuses the file name %j',
        async (fileName) => {
            const res = await send('POST', `/${RELEASE_ID}/builds`, {
                buildKey: 'Lite',
                label: 'Lite',
                fileName,
            });
            expect(res.status).toBe(400);
            expect(lockRelease).not.toHaveBeenCalled();
        },
    );

    it('refuses a scheduled release', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'scheduled' }),
        );

        const res = await send('POST', `/${RELEASE_ID}/builds`, {
            buildKey: 'RC2',
            label: 'RC2',
            fileName: 'SACR.B7.5.0_RC2.blend',
        });

        expect(res.status).toBe(409);
        expect(insertBuilds).not.toHaveBeenCalled();
    });

    it('refuses a release scheduled for deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ state: 'deleting' }));

        const res = await send('POST', `/${RELEASE_ID}/builds`, {
            buildKey: 'RC2',
            label: 'RC2',
            fileName: 'SACR.B7.5.0_RC2.blend',
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({
            message: expect.stringContaining('scheduled for deletion'),
        });
        expect(insertBuilds).not.toHaveBeenCalled();
    });

    it.each([
        [
            'release_builds_release_id_build_key_key',
            'This release already has a build with this key.',
        ],
        [
            'release_builds_release_id_file_name_key',
            'This release already has a build with this file name.',
        ],
        [
            'release_builds_single_build',
            'This project is single-build, so each release holds one build.',
        ],
    ])(
        'answers 409 when the database refuses it (%s)',
        async (constraint, message) => {
            vi.mocked(lockRelease).mockResolvedValue(locked());
            vi.mocked(insertBuilds).mockRejectedValue(
                pgError(
                    constraint === 'release_builds_single_build'
                        ? '23514'
                        : '23505',
                    constraint,
                ),
            );

            const res = await send('POST', `/${RELEASE_ID}/builds`, {
                buildKey: 'Pack',
                label: 'Pack',
                fileName: 'SACR.R7.4.1_Pack.blend',
            });

            expect(res.status).toBe(409);
            expect(await res.json()).toEqual({ code: 'conflict', message });
        },
    );
});

describe('POST /projects/{slug}/releases with builds', () => {
    beforeEach(() => {
        vi.mocked(createRelease).mockResolvedValue(RELEASE_ID);
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('creates the release with its builds, in the order sent', async () => {
        vi.mocked(getProject).mockResolvedValue(project(true));

        const res = await send(
            'POST',
            '/projects/blender-development/releases',
            {
                branchKey: 'beta',
                version: '1.0.0-beta.4',
                builds: [
                    { buildKey: 'Pack', label: 'Pack', fileName: 'a.zip' },
                    { buildKey: 'Lite', label: 'Lite', fileName: 'b.zip' },
                ],
            },
        );

        expect(res.status).toBe(201);
        expect(insertBuilds).toHaveBeenCalledWith(db, RELEASE_ID, [
            expect.objectContaining({ build_key: 'Pack', file_name: 'a.zip' }),
            expect.objectContaining({ build_key: 'Lite', file_name: 'b.zip' }),
        ]);
        expect(audits()).toMatchObject([
            {
                action: 'release.create',
                result: 'success',
                details: { builds: ['Pack', 'Lite'] },
            },
        ]);
    });

    it('refuses two builds for a single-build project before creating anything', async () => {
        vi.mocked(getProject).mockResolvedValue(project(false));

        const res = await send(
            'POST',
            '/projects/blender-development/releases',
            {
                branchKey: 'beta',
                version: '1.0.0-beta.4',
                builds: [
                    { label: 'One', fileName: 'a.zip' },
                    { label: 'Two', fileName: 'b.zip' },
                ],
            },
        );

        expect(res.status).toBe(409);
        expect(createRelease).not.toHaveBeenCalled();
    });

    it('refuses two builds with one file name', async () => {
        const res = await send(
            'POST',
            '/projects/blender-development/releases',
            {
                branchKey: 'beta',
                version: '1.0.0-beta.4',
                builds: [
                    { buildKey: 'A', label: 'A', fileName: 'a.zip' },
                    { buildKey: 'B', label: 'B', fileName: 'a.zip' },
                ],
            },
        );

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
            message: 'builds.1.fileName: Each build needs its own file name',
        });
        expect(getProject).not.toHaveBeenCalled();
    });
});

describe('PATCH /{id}/builds/{buildId}', () => {
    beforeEach(() => {
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('saves the label and notes and audits what changed', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getBuild).mockResolvedValue({
            build: build(),
            current: true,
        });

        const res = await send('PATCH', `/${RELEASE_ID}/builds/${BUILD_ID}`, {
            updatedAt: UPDATED_AT,
            label: 'Pack (all assets)',
            notes: 'Includes the HDRIs',
        });

        expect(res.status).toBe(200);
        expect(getBuild).toHaveBeenCalledWith(
            db,
            RELEASE_ID,
            BUILD_ID,
            UPDATED_AT,
        );
        expect(updateBuild).toHaveBeenCalledWith(
            db,
            BUILD_ID,
            { label: 'Pack (all assets)', notes: 'Includes the HDRIs' },
            false,
        );
        expect(audits()).toMatchObject([
            {
                action: 'release_build.update',
                result: 'success',
                details: {
                    changed: {
                        label: { old: 'Pack', new: 'Pack (all assets)' },
                        notes: { old: null, new: 'Includes the HDRIs' },
                    },
                },
            },
        ]);
    });

    it("locks a published build's key and file name", async () => {
        const published = build({ published: true, uploaded: true });
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published', builds: [published] }),
        );
        vi.mocked(getBuild).mockResolvedValue({
            build: published,
            current: true,
        });

        const res = await send('PATCH', `/${RELEASE_ID}/builds/${BUILD_ID}`, {
            updatedAt: UPDATED_AT,
            fileName: 'renamed.blend',
        });

        expect(res.status).toBe(409);
        expect(updateBuild).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'locked' } },
        ]);
    });

    it('forgets the uploaded file of a renamed draft build and removes its object', async () => {
        const uploaded = build({ uploaded: true, sha256: FILE_HASH });
        objects.set(STAGING_KEY, FILE);
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ builds: [uploaded] }),
        );
        vi.mocked(getBuild).mockResolvedValue({
            build: uploaded,
            current: true,
        });

        const res = await send('PATCH', `/${RELEASE_ID}/builds/${BUILD_ID}`, {
            updatedAt: UPDATED_AT,
            fileName: 'SACR.R7.4.1_Full.blend',
        });

        expect(res.status).toBe(200);
        expect(updateBuild).toHaveBeenCalledWith(
            db,
            BUILD_ID,
            { file_name: 'SACR.R7.4.1_Full.blend' },
            true,
        );
        expect(bucket.delete).toHaveBeenCalledWith(STAGING_KEY);
        expect(objects.has(STAGING_KEY)).toBe(false);
    });

    it('answers 409 stale_row for an out-of-date copy', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getBuild).mockResolvedValue({
            build: build(),
            current: false,
        });

        const res = await send('PATCH', `/${RELEASE_ID}/builds/${BUILD_ID}`, {
            updatedAt: UPDATED_AT,
            label: 'Pack 2',
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(updateBuild).not.toHaveBeenCalled();
    });

    it('refuses a change while the release is being deleted', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ state: 'deleting' }));
        vi.mocked(getBuild).mockResolvedValue({
            build: build(),
            current: true,
        });

        const res = await send('PATCH', `/${RELEASE_ID}/builds/${BUILD_ID}`, {
            updatedAt: UPDATED_AT,
            label: 'Pack 2',
        });

        expect(res.status).toBe(409);
        expect(updateBuild).not.toHaveBeenCalled();
    });

    it('answers 404 for a build of another release', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getBuild).mockResolvedValue(null);

        const res = await send('PATCH', `/${RELEASE_ID}/builds/${BUILD_ID}`, {
            updatedAt: UPDATED_AT,
            label: 'Pack 2',
        });

        expect(res.status).toBe(404);
    });
});

describe('PUT /{id}/builds/order', () => {
    const two = [build(), build({ id: OTHER_BUILD_ID, buildKey: 'Lite' })];

    it('puts the builds in the order sent', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ builds: two }));
        vi.mocked(orderBuilds).mockResolvedValue(true);
        vi.mocked(getRelease).mockResolvedValue(release({ builds: two }));

        const res = await send('PUT', `/${RELEASE_ID}/builds/order`, {
            buildIds: [OTHER_BUILD_ID, BUILD_ID],
        });

        expect(res.status).toBe(200);
        expect(orderBuilds).toHaveBeenCalledWith(db, RELEASE_ID, [
            OTHER_BUILD_ID,
            BUILD_ID,
        ]);
    });

    it("answers 409 stale_row when the builds sent aren't the release's", async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ builds: two }));

        const res = await send('PUT', `/${RELEASE_ID}/builds/order`, {
            buildIds: [BUILD_ID],
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(orderBuilds).not.toHaveBeenCalled();
    });

    it('refuses a build twice', async () => {
        const res = await send('PUT', `/${RELEASE_ID}/builds/order`, {
            buildIds: [BUILD_ID, BUILD_ID],
        });
        expect(res.status).toBe(400);
    });

    it('answers 409 when two builds would share a place', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ builds: two }));
        vi.mocked(orderBuilds).mockRejectedValue(
            pgError('23505', 'release_builds_release_id_display_order_key'),
        );

        const res = await send('PUT', `/${RELEASE_ID}/builds/order`, {
            buildIds: [OTHER_BUILD_ID, BUILD_ID],
        });

        expect(res.status).toBe(409);
    });
});

describe('POST /{id}/builds/{buildId}/upload', () => {
    const body = {
        size: FILE.byteLength,
        contentType: 'application/x-blender',
        sha256: FILE_HASH.toUpperCase(),
    };

    beforeEach(() => {
        vi.mocked(startUpload).mockResolvedValue(UPLOAD_ID);
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('records the upload and answers a presigned PUT URL for the staging key', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());

        const res = await send(
            'POST',
            `/${RELEASE_ID}/builds/${BUILD_ID}/upload`,
            body,
        );

        expect(res.status).toBe(200);
        const json = (await res.json()) as {
            upload: { id: string; url: string; headers: unknown };
            release: unknown;
        };
        expect(json.upload.id).toBe(UPLOAD_ID);
        expect(json.upload.headers).toEqual({
            'Content-Type': 'application/x-blender',
        });
        const url = new URL(json.upload.url);
        expect(url.origin).toBe('https://account.r2.cloudflarestorage.com');
        expect(url.pathname).toBe(
            `/sedaia-web-platform-storage/${STAGING_KEY}`,
        );
        expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
        expect(url.searchParams.get('X-Amz-Signature')).toMatch(
            /^[0-9a-f]{64}$/,
        );
        expect(json.release).toEqual(release());
        expect(startUpload).toHaveBeenCalledWith(
            db,
            {
                buildId: BUILD_ID,
                key: STAGING_KEY,
                size: FILE.byteLength,
                contentType: 'application/x-blender',
                sha256: FILE_HASH,
                userId: USER_ID,
            },
            '1 day',
        );
        expect(audits()).toMatchObject([
            {
                action: 'release_build.upload',
                result: 'success',
                details: { stage: 'started', uploadId: UPLOAD_ID },
            },
        ]);
    });

    it("refuses a published build's file", async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({
                state: 'published',
                builds: [build({ published: true, uploaded: true })],
            }),
        );

        const res = await send(
            'POST',
            `/${RELEASE_ID}/builds/${BUILD_ID}/upload`,
            body,
        );

        expect(res.status).toBe(409);
        expect(startUpload).not.toHaveBeenCalled();
    });

    it.each(['text/html', 'image/svg+xml', 'application/javascript'])(
        'refuses the content type %s',
        async (contentType) => {
            const res = await send(
                'POST',
                `/${RELEASE_ID}/builds/${BUILD_ID}/upload`,
                { ...body, contentType },
            );
            expect(res.status).toBe(400);
            expect(lockRelease).not.toHaveBeenCalled();
        },
    );

    it('refuses a file over 5 GiB', async () => {
        const res = await send(
            'POST',
            `/${RELEASE_ID}/builds/${BUILD_ID}/upload`,
            { ...body, size: 5 * 1024 ** 3 + 1 },
        );
        expect(res.status).toBe(400);
    });

    it('changes nothing without the R2 secrets', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        delete env.R2_SECRET_ACCESS_KEY;

        const res = await send(
            'POST',
            `/${RELEASE_ID}/builds/${BUILD_ID}/upload`,
            body,
        );

        expect(res.status).toBe(500);
        expect(startUpload).not.toHaveBeenCalled();
    });
});

describe('POST /{id}/builds/{buildId}/upload/finish', () => {
    const path = `/${RELEASE_ID}/builds/${BUILD_ID}/upload/finish`;

    beforeEach(() => {
        vi.mocked(getRelease).mockResolvedValue(release());
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getUpload).mockResolvedValue(upload());
        vi.mocked(deleteUpload).mockResolvedValue(true);
    });

    it('records the verified size, hash and content type together', async () => {
        objects.set(STAGING_KEY, FILE);

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(200);
        expect(getUpload).toHaveBeenCalledWith(db, UPLOAD_ID, USER_ID);
        expect(recordUpload).toHaveBeenCalledWith(db, BUILD_ID, {
            size: FILE.byteLength,
            sha256: FILE_HASH,
            contentType: 'application/x-blender',
        });
        expect(deleteUpload).toHaveBeenCalledWith(db, UPLOAD_ID);
        expect(objects.has(STAGING_KEY)).toBe(true);
        expect(audits()).toMatchObject([
            {
                action: 'release_build.upload',
                result: 'success',
                details: { stage: 'finished', sha256: FILE_HASH },
            },
        ]);
    });

    it('answers 422 object_missing when nothing was uploaded', async () => {
        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(422);
        expect(await res.json()).toMatchObject({ code: 'object_missing' });
        expect(deleteUpload).toHaveBeenCalledWith(db, UPLOAD_ID);
        expect(recordUpload).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'object_missing' } },
        ]);
    });

    it('answers 422 size_mismatch for a short upload and removes it', async () => {
        objects.set(STAGING_KEY, FILE.slice(0, 10));

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(422);
        expect(await res.json()).toMatchObject({
            code: 'size_mismatch',
            expected: FILE.byteLength,
            actual: 10,
        });
        expect(bucket.get).not.toHaveBeenCalled();
        expect(objects.has(STAGING_KEY)).toBe(false);
        expect(deleteUpload).toHaveBeenCalledWith(db, UPLOAD_ID);
        expect(recordUpload).not.toHaveBeenCalled();
    });

    it('answers 422 hash_mismatch with both hashes and removes the upload', async () => {
        const damaged = FILE.slice();
        damaged[0] = damaged[0]! ^ 0xff;
        objects.set(STAGING_KEY, damaged);
        const actual = createHash('sha256').update(damaged).digest('hex');

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(422);
        expect(await res.json()).toMatchObject({
            code: 'hash_mismatch',
            expected: FILE_HASH,
            actual,
        });
        expect(objects.has(STAGING_KEY)).toBe(false);
        expect(recordUpload).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                result: 'failure',
                details: {
                    reason: 'hash_mismatch',
                    expected: FILE_HASH,
                    actual,
                },
            },
        ]);
    });

    it('answers 404 for an abandoned upload past its window, and removes it', async () => {
        objects.set(STAGING_KEY, FILE);
        vi.mocked(getUpload).mockResolvedValue(upload({ expired: true }));

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(404);
        expect(deleteUpload).toHaveBeenCalledWith(db, UPLOAD_ID);
        expect(objects.has(STAGING_KEY)).toBe(false);
        expect(recordUpload).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'upload_expired' } },
        ]);
    });

    it('answers 404 for an upload a newer one replaced, leaving its object alone', async () => {
        objects.set(STAGING_KEY, FILE);
        vi.mocked(getUpload).mockResolvedValue(null);

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(404);
        expect(objects.has(STAGING_KEY)).toBe(true);
        expect(deleteUpload).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'unknown_upload' } },
        ]);
    });

    it('answers 409 when a newer upload started while this one was checked', async () => {
        objects.set(STAGING_KEY, FILE);
        vi.mocked(deleteUpload).mockResolvedValue(false);

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(409);
        expect(recordUpload).not.toHaveBeenCalled();
        expect(objects.has(STAGING_KEY)).toBe(true);
    });

    it('answers 409 when the file name changed during the upload', async () => {
        vi.mocked(getRelease).mockResolvedValue(
            release({ builds: [build({ fileName: 'renamed.blend' })] }),
        );
        objects.set(STAGING_KEY, FILE);

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(409);
        expect(objects.has(STAGING_KEY)).toBe(false);
        expect(recordUpload).not.toHaveBeenCalled();
    });

    it('answers 502 r2_error when R2 fails', async () => {
        bucket.head.mockRejectedValue(new Error('R2 is down'));

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(502);
        expect(await res.json()).toMatchObject({ code: 'r2_error' });
        expect(recordUpload).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                result: 'failure',
                details: { reason: 'r2_error', message: 'R2 is down' },
            },
        ]);
    });

    it("refuses a published build's upload", async () => {
        vi.mocked(getRelease).mockResolvedValue(
            release({
                state: 'published',
                builds: [build({ published: true })],
            }),
        );

        const res = await send('POST', path, { uploadId: UPLOAD_ID });

        expect(res.status).toBe(409);
        expect(getUpload).not.toHaveBeenCalled();
    });
});

describe('GET /{id}/builds/{buildId}/file', () => {
    const path = `/${RELEASE_ID}/builds/${BUILD_ID}/file`;

    it("downloads a draft build's staged file", async () => {
        objects.set(STAGING_KEY, FILE);
        vi.mocked(getRelease).mockResolvedValue(
            release({
                builds: [
                    build({
                        uploaded: true,
                        contentType: 'application/x-blender',
                    }),
                ],
            }),
        );

        const res = await send('GET', path);

        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toBe('application/x-blender');
        expect(res.headers.get('Content-Disposition')).toBe(
            'attachment; filename="SACR.R7.4.1_Pack.blend"',
        );
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(FILE);
    });

    it('answers 404 before a file is verified', async () => {
        objects.set(STAGING_KEY, FILE);
        vi.mocked(getRelease).mockResolvedValue(release());

        const res = await send('GET', path);

        expect(res.status).toBe(404);
        expect(bucket.get).not.toHaveBeenCalled();
    });
});
