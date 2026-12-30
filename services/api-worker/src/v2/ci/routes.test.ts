// Specs for /v2/ci, with the database helpers mocked and the asset bucket in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { presignPut } from '~/lib/r2-presign.ts';
import { sha256, memoryBucket, stubWorkersGlobals } from '~/test/workers';
import { useAdminDatabase } from '~/v2/admin/lib/client';
import { transaction, writeAudit, type AuditEntry } from '~/v2/admin/lib/sql';
import { stagingKey } from '~/v2/admin/releases/files';
import {
    catalogToday,
    createRelease,
    deleteDraftBuild,
    deleteUpload,
    getProject,
    getRelease,
    getUpload,
    insertBuilds,
    lockCdnPaths,
    lockPublishing,
    lockRelease,
    publishRelease,
    recordUpload,
    setLabels,
    startUpload,
    updateBuild,
    updateRelease,
    type LockedRelease,
} from '~/v2/admin/releases/sql';
import type {
    CiTarget,
    ReleaseBuild,
    ReleaseProjectData,
    ReleaseResponse,
} from '~/v2/admin/releases/types';
import { findApiKey, getProjectSlug, touchApiKey, type ApiKeyRow } from './lib';
import { API_KEY_SECRET_LENGTH } from './lib/constants.ts';
import { mintApiKey } from './lib/tokens';
import { ciTarget } from './lib/target';
import { carriedFields, findReleaseAt, ownedRelease } from './sql';
import type {
    CiErrorResponse,
    CiReleaseResponse,
    CiWhoamiResponse,
} from './types';

vi.mock('~/v2/admin/lib/client', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/v2/admin/lib/client')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('~/v2/admin/lib/sql', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/v2/admin/lib/sql')>()),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./lib/sql', () => ({
    findApiKey: vi.fn(),
    getProjectSlug: vi.fn(),
    touchApiKey: vi.fn(),
}));
vi.mock('./lib/target');
vi.mock('./sql');
vi.mock('~/lib/r2-presign.ts', () => ({ presignPut: vi.fn() }));
vi.mock('~/v2/admin/releases/sql', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/v2/admin/releases/sql')>()),
    catalogToday: vi.fn(),
    createRelease: vi.fn(),
    deleteDraftBuild: vi.fn(),
    deleteUpload: vi.fn(),
    getProject: vi.fn(),
    getRelease: vi.fn(),
    getUpload: vi.fn(),
    insertBuilds: vi.fn(),
    lockCdnPaths: vi.fn(),
    lockPublishing: vi.fn(),
    lockRelease: vi.fn(),
    publishRelease: vi.fn(),
    recordUpload: vi.fn(),
    setLabels: vi.fn(),
    startUpload: vi.fn(),
    updateBuild: vi.fn(),
    updateRelease: vi.fn(),
}));

// region Fixtures
const db = { fake: 'client' };
const IP = '203.0.113.7';
const SLUG = 'sakura-character-rig';
const KEY_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const RELEASE_ID = '33333333-3333-4333-8333-333333333333';
const RIG_ID = '44444444-4444-4444-8444-444444444444';
const DOCS_ID = '55555555-5555-4555-8555-555555555555';
const NEW_ID = '66666666-6666-4666-8666-666666666666';
const UPLOAD_ID = '77777777-7777-4777-8777-777777777777';
const OTHER_KEY_ID = '88888888-8888-4888-8888-888888888888';
const UPDATED_AT = '2026-12-12T10:00:00.123456+00:00';
const TODAY = '2026-12-12';
const RIG_HASH = 'a'.repeat(64);
const DOCS_HASH = 'b'.repeat(64);
const ZIP = 'application/zip';

const keyLimit = vi.fn();
const failLimit = vi.fn();
const deniedLimit = vi.fn();
let storage: ReturnType<typeof memoryBucket>;
let env: Record<string, unknown>;
let token: string;
let row: ApiKeyRow;
let logged: unknown[][];
/** The release the mocked queries read and write. */
let current: ReleaseResponse | null;

function build(overrides: Partial<ReleaseBuild> = {}): ReleaseBuild {
    return {
        id: RIG_ID,
        buildKey: 'rig',
        label: 'Rig',
        fileName: 'rig.zip',
        sizeBytes: 100,
        uploaded: true,
        published: false,
        deleteAfter: null,
        notes: null,
        sha256: RIG_HASH,
        contentType: ZIP,
        uploadedAt: UPDATED_AT,
        cdnPath: null,
        publishedAt: null,
        updatedAt: UPDATED_AT,
        ...overrides,
    };
}

/** The docs build, whose file isn't verified yet. */
const docs = (overrides: Partial<ReleaseBuild> = {}) =>
    build({
        id: DOCS_ID,
        buildKey: 'docs',
        label: 'Docs',
        fileName: 'docs.zip',
        sizeBytes: null,
        uploaded: false,
        sha256: null,
        contentType: null,
        uploadedAt: null,
        ...overrides,
    });

function release(overrides: Partial<ReleaseResponse> = {}): ReleaseResponse {
    return {
        id: RELEASE_ID,
        projectSlug: SLUG,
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
        builds: [build(), docs()],
        createdByApiKey: null,
        updatedAt: UPDATED_AT,
        deleteAfter: null,
        productName: null,
        requiresVersion: null,
        requiresVersionBasis: null,
        license: null,
        changelog: 'Old changelog',
        notes: 'Old notes',
        gitTag: 'v7.4.1',
        createdAt: UPDATED_AT,
        ...overrides,
    };
}

function project(): ReleaseProjectData {
    return {
        id: PROJECT_ID,
        slug: SLUG,
        multiBuild: true,
        updatedAt: UPDATED_AT,
        branches: [
            { key: 'release', prefix: 'R', description: '' },
            { key: 'beta', prefix: 'B', description: '' },
        ],
    } as unknown as ReleaseProjectData;
}

function locked(value: ReleaseResponse): LockedRelease {
    return {
        release: value,
        projectId: PROJECT_ID,
        current: true,
        branches: [
            { key: 'release', prefix: 'R', description: '' },
            { key: 'beta', prefix: 'B', description: '' },
        ],
        multiBuild: true,
        cdnPrefix: 'blender/sakura-character-rig/',
        versionFolders: true,
    };
}

const TARGET: CiTarget = {
    project: SLUG,
    branches: [{ key: 'release', prefix: 'R' }],
    fileNameTemplate: '{build}.{version}.zip',
    builds: [{ name: 'rig', label: 'Rig', fileName: 'rig.zip' }],
};

/** A manifest build as a workflow sends it. */
const rigFile = {
    name: 'rig',
    fileName: 'rig.zip',
    size: 100,
    contentType: ZIP,
    sha256: RIG_HASH,
};
const docsFile = {
    name: 'docs',
    fileName: 'docs.zip',
    size: 50,
    contentType: ZIP,
    sha256: DOCS_HASH,
};

const manifest = (builds: unknown[] = [rigFile, docsFile]) => ({
    branch: 'release',
    version: 'R7.4.1',
    changelog: '## Fixed\n- A thing',
    notes: 'Some notes',
    builds,
});

beforeEach(async () => {
    vi.resetAllMocks();
    logged = [];
    for (const level of ['error', 'warn', 'log', 'info'] as const) {
        vi.spyOn(console, level).mockImplementation((...args) => {
            logged.push(args);
        });
    }
    stubWorkersGlobals();
    storage = memoryBucket();
    env = {
        ASSETS_BUCKET: storage.bucket,
        CI_KEY_RATE_LIMIT: { limit: keyLimit },
        CI_KEY_FAIL_RATE_LIMIT: { limit: failLimit },
        CI_KEY_DENIED_AUDIT_LIMIT: { limit: deniedLimit },
    };
    keyLimit.mockResolvedValue({ success: true });
    failLimit.mockResolvedValue({ success: true });
    deniedLimit.mockResolvedValue({ success: true });

    const minted = await mintApiKey();
    token = minted.token;
    row = {
        id: KEY_ID,
        secretHash: minted.hash,
        projectId: PROJECT_ID,
        name: 'CI',
        scope: 'publish',
        branches: [],
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: null,
    };
    vi.mocked(findApiKey).mockImplementation(async (_db, lookup) =>
        lookup === minted.lookup ? row : null,
    );
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    vi.mocked(getProjectSlug).mockResolvedValue(SLUG);
    vi.mocked(ciTarget).mockResolvedValue(TARGET);
    vi.mocked(ownedRelease).mockResolvedValue(true);
    vi.mocked(findReleaseAt).mockResolvedValue(null);
    vi.mocked(carriedFields).mockResolvedValue({
        productName: null,
        license: null,
        labels: {},
    });
    vi.mocked(getProject).mockResolvedValue(project());
    vi.mocked(presignPut).mockImplementation(async (_env, _bucket, key) => ({
        url: `https://r2.example.test/${key}?signature=x`,
        method: 'PUT',
        expiresAt: '2026-12-12T11:00:00.000Z',
    }));
    vi.mocked(lockPublishing).mockResolvedValue(true);
    vi.mocked(catalogToday).mockResolvedValue(TODAY);

    // An in-memory release for the queries to read and write
    current = release();
    vi.mocked(getRelease).mockImplementation(async () => current);
    vi.mocked(lockRelease).mockImplementation(async () =>
        current ? locked(current) : null,
    );
    vi.mocked(updateRelease).mockImplementation(async (_db, _id, columns) => {
        if (columns.changelog_md !== undefined) {
            current!.changelog = columns.changelog_md;
        }
        if (columns.notes_md !== undefined) current!.notes = columns.notes_md;
    });
    vi.mocked(updateBuild).mockImplementation(
        async (_db, id, columns, clear) => {
            const target = current!.builds.find((b) => b.id === id)!;
            if (columns.file_name) target.fileName = columns.file_name;
            if (clear) {
                Object.assign(target, {
                    sizeBytes: null,
                    sha256: null,
                    contentType: null,
                    uploaded: false,
                    uploadedAt: null,
                });
            }
        },
    );
    vi.mocked(deleteDraftBuild).mockImplementation(async (_db, id) => {
        current!.builds = current!.builds.filter((b) => b.id !== id);
        return true;
    });
    vi.mocked(insertBuilds).mockImplementation(async (_db, _id, added) => {
        const ids = added.map(
            (b) => ({ rig: RIG_ID, docs: DOCS_ID })[b.build_key] ?? NEW_ID,
        );
        current!.builds.push(
            ...added.map((b, i) =>
                docs({
                    id: ids[i]!,
                    buildKey: b.build_key,
                    label: b.label,
                    fileName: b.file_name,
                }),
            ),
        );
        return ids;
    });
    vi.mocked(startUpload).mockResolvedValue(UPLOAD_ID);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function send(
    method: string,
    path: string,
    options: {
        body?: unknown;
        headers?: Record<string, string>;
        auth?: string | null;
    } = {},
) {
    const { body, headers, auth = token } = options;
    return createApp().request(
        `/v2/ci${path}`,
        {
            method,
            headers: {
                'CF-Connecting-IP': IP,
                ...(auth !== null && { Authorization: `Bearer ${auth}` }),
                ...(body !== undefined && {
                    'Content-Type': 'application/json',
                }),
                ...headers,
            },
            ...(body !== undefined && { body: JSON.stringify(body) }),
        },
        env,
    );
}

const create = (body: unknown = manifest(), key = 'repo@v7.4.1') =>
    send('POST', '/releases', { body, headers: { 'Idempotency-Key': key } });

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}

/** The audit entries of one action. */
const entries = (action: string) =>
    audits().filter((entry) => entry.action === action);

/** Whether the token, or its secret, shows up anywhere in the audits or the console. */
function leaks(): boolean {
    // Everything after `sedaia_ci_<lookup>_`. The secret is base64url and can hold `_` itself,
    // so splitting on it would sometimes leave a character or two that turn up by chance
    const secret = token.slice(-API_KEY_SECRET_LENGTH);
    const text = JSON.stringify([audits(), logged]);
    return text.includes(token) || text.includes(secret);
}
// endregion

describe('authentication', () => {
    it('answers a missing key and a wrong one with the same 401 invalid_key', async () => {
        const none = await send('GET', '/whoami', { auth: null });
        const wrong = await send('GET', '/whoami', {
            auth: `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`,
        });

        expect(none.status).toBe(401);
        expect(await none.json()).toEqual({ error: 'invalid_key' });
        expect(wrong.status).toBe(401);
        expect(await wrong.json()).toEqual({ error: 'invalid_key' });
        expect([...wrong.headers.entries()]).toEqual([
            ...none.headers.entries(),
        ]);
    });

    it('answers a draft key on publish with 401 invalid_key and publishes nothing', async () => {
        row.scope = 'draft';

        const res = await send('POST', `/releases/${RELEASE_ID}/publish`);

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'invalid_key' });
        expect(publishRelease).not.toHaveBeenCalled();
    });

    it('lets a draft key use the other routes', async () => {
        row.scope = 'draft';
        expect((await send('GET', '/whoami')).status).toBe(200);
        expect((await send('GET', `/releases/${RELEASE_ID}`)).status).toBe(200);
    });
});

describe('GET /whoami', () => {
    it('answers the key and its target', async () => {
        row.branches = ['release'];

        const res = await send('GET', '/whoami');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            name: 'CI',
            scope: 'publish',
            expiresAt: row.expiresAt.toISOString(),
            target: TARGET,
        } satisfies CiWhoamiResponse);
        expect(ciTarget).toHaveBeenCalledWith(db, PROJECT_ID, ['release']);
        expect(touchApiKey).toHaveBeenCalledWith(db, KEY_ID, IP);
    });
});

describe('POST /releases', () => {
    it('creates the draft under the key and answers 201 with an upload for each build', async () => {
        current = release({ builds: [] });
        vi.mocked(carriedFields).mockResolvedValue({
            productName: 'Sakura Rig',
            license: 'GPL-3.0',
            labels: { rig: 'Rig pack' },
        });
        vi.mocked(createRelease).mockResolvedValue(RELEASE_ID);

        const res = await create();

        expect(res.status).toBe(201);
        const body = (await res.json()) as CiReleaseResponse;
        expect(body.release.id).toBe(RELEASE_ID);
        expect(body.uploads).toHaveLength(2);
        expect(body.uploads[0]).toEqual({
            buildId: RIG_ID,
            name: 'rig',
            uploadId: UPLOAD_ID,
            url: `https://r2.example.test/${stagingKey(RIG_ID, 'rig.zip')}?signature=x`,
            method: 'PUT',
            headers: { 'Content-Type': ZIP },
            expiresAt: '2026-12-12T11:00:00.000Z',
        });
        expect(body.uploads[1]!.name).toBe('docs');

        // The version loses its prefix; the key owns the release; what the branch had is carried
        expect(createRelease).toHaveBeenCalledWith(
            db,
            PROJECT_ID,
            expect.objectContaining({
                branch_key: 'release',
                version: '7.4.1',
                product_name: 'Sakura Rig',
                license_name: 'GPL-3.0',
                changelog_md: '## Fixed\n- A thing',
                notes_md: 'Some notes',
                created_by_api_key: KEY_ID,
            }),
        );
        expect(insertBuilds).toHaveBeenCalledWith(db, RELEASE_ID, [
            {
                build_key: 'rig',
                label: 'Rig pack',
                notes: null,
                file_name: 'rig.zip',
            },
            {
                build_key: 'docs',
                label: 'docs',
                notes: null,
                file_name: 'docs.zip',
            },
        ]);
        // Each upload is the key's, with the manifest's declared file
        expect(startUpload).toHaveBeenCalledWith(
            db,
            expect.objectContaining({
                buildId: RIG_ID,
                size: 100,
                contentType: ZIP,
                sha256: RIG_HASH,
                apiKeyId: KEY_ID,
            }),
            expect.any(String),
        );
        expect(vi.mocked(startUpload).mock.calls[0]![1]).not.toHaveProperty(
            'userId',
        );
    });

    it('audits under the key, with the idempotency key and never the token', async () => {
        current = release({ builds: [] });
        vi.mocked(createRelease).mockResolvedValue(RELEASE_ID);

        await create(manifest(), 'repo@v7.4.1');

        expect(audits().length).toBeGreaterThan(0);
        for (const entry of audits()) {
            expect(entry).toMatchObject({
                userId: null,
                apiKeyId: KEY_ID,
                username: `ci:${SLUG}/CI`,
                ip: IP,
            });
        }
        expect(entries('release.create')).toEqual([
            expect.objectContaining({
                result: 'success',
                details: expect.objectContaining({
                    id: RELEASE_ID,
                    idempotencyKey: 'repo@v7.4.1',
                    branch: 'release',
                    version: '7.4.1',
                }),
            }),
        ]);
        expect(entries('release_build.upload')).toHaveLength(2);
        expect(leaks()).toBe(false);
    });

    it('answers 400 without an Idempotency-Key, and creates nothing', async () => {
        const res = await send('POST', '/releases', { body: manifest() });

        expect(res.status).toBe(400);
        expect(((await res.json()) as CiErrorResponse).code).toBe(
            'invalid_request',
        );
        expect(createRelease).not.toHaveBeenCalled();
        expect(entries('release.create')).toEqual([
            expect.objectContaining({
                result: 'failure',
                apiKeyId: KEY_ID,
                details: expect.objectContaining({ reason: 'invalid_request' }),
            }),
        ]);
    });

    it('answers 400 for a bad manifest', async () => {
        for (const bad of [
            { ...manifest(), builds: [] },
            { ...manifest(), version: 'seven' },
            { ...manifest([rigFile, { ...docsFile, name: 'rig' }]) },
            { ...manifest([{ ...rigFile, sha256: 'nope' }]) },
            { ...manifest([{ ...rigFile, contentType: 'text/html' }]) },
        ]) {
            const res = await create(bad);
            expect(res.status).toBe(400);
        }
        expect(createRelease).not.toHaveBeenCalled();
    });

    it('answers 403 branch_not_allowed for a branch outside the key, audited as a failure', async () => {
        row.branches = ['beta'];

        const res = await create(manifest());

        expect(res.status).toBe(403);
        expect(((await res.json()) as CiErrorResponse).code).toBe(
            'branch_not_allowed',
        );
        expect(createRelease).not.toHaveBeenCalled();
        expect(entries('release.create')).toEqual([
            expect.objectContaining({
                result: 'failure',
                apiKeyId: KEY_ID,
                details: expect.objectContaining({
                    reason: 'branch_not_allowed',
                    branch: 'release',
                    allowed: ['beta'],
                }),
            }),
        ]);
    });

    it('lets a key with no branch list write any branch', async () => {
        row.branches = [];
        vi.mocked(createRelease).mockResolvedValue(RELEASE_ID);
        expect((await create()).status).toBe(201);
    });

    it('answers 400 for a branch the project does not have', async () => {
        const res = await create({ ...manifest(), branch: 'nightly' });
        expect(res.status).toBe(400);
        expect(createRelease).not.toHaveBeenCalled();
    });

    it("answers the key's own draft again with 200, creating nothing and uploading only the unverified file", async () => {
        vi.mocked(findReleaseAt).mockResolvedValue({
            id: RELEASE_ID,
            createdByApiKey: KEY_ID,
        });

        const res = await create();

        expect(res.status).toBe(200);
        const body = (await res.json()) as CiReleaseResponse;
        expect(body.release.id).toBe(RELEASE_ID);
        expect(body.uploads.map((u) => u.name)).toEqual(['docs']);
        expect(body.uploads[0]).toMatchObject({
            buildId: DOCS_ID,
            uploadId: UPLOAD_ID,
            method: 'PUT',
        });
        expect(findReleaseAt).toHaveBeenCalledWith(
            db,
            PROJECT_ID,
            'release',
            '7.4.1',
        );
        expect(createRelease).not.toHaveBeenCalled();
        expect(insertBuilds).not.toHaveBeenCalled();
        expect(updateBuild).not.toHaveBeenCalled();
        expect(deleteDraftBuild).not.toHaveBeenCalled();
        expect(entries('release.create')).toEqual([
            expect.objectContaining({
                result: 'success',
                details: expect.objectContaining({
                    id: RELEASE_ID,
                    resumed: true,
                    idempotencyKey: 'repo@v7.4.1',
                }),
            }),
        ]);
    });

    it('applies the replace rules on a retry whose builds differ, leaving the changelog alone', async () => {
        vi.mocked(findReleaseAt).mockResolvedValue({
            id: RELEASE_ID,
            createdByApiKey: KEY_ID,
        });

        // docs is gone from the manifest; rig has a new hash
        const res = await create(
            manifest([{ ...rigFile, sha256: 'c'.repeat(64) }]),
        );

        expect(res.status).toBe(200);
        expect(deleteDraftBuild).toHaveBeenCalledWith(db, DOCS_ID);
        expect(updateBuild).toHaveBeenCalledWith(
            db,
            RIG_ID,
            { file_name: 'rig.zip' },
            true,
        );
        expect(updateRelease).not.toHaveBeenCalled();
        const body = (await res.json()) as CiReleaseResponse;
        expect(body.uploads.map((u) => u.name)).toEqual(['rig']);
        expect(vi.mocked(startUpload).mock.calls[0]![1]).toMatchObject({
            buildId: RIG_ID,
            sha256: 'c'.repeat(64),
        });
    });

    it.each([
        ['a person', null],
        ['another key', OTHER_KEY_ID],
    ])("answers 409 release_exists for %s's release", async (_who, owner) => {
        vi.mocked(findReleaseAt).mockResolvedValue({
            id: RELEASE_ID,
            createdByApiKey: owner,
        });

        const res = await create();

        expect(res.status).toBe(409);
        expect(((await res.json()) as CiErrorResponse).code).toBe(
            'release_exists',
        );
        expect(createRelease).not.toHaveBeenCalled();
        expect(startUpload).not.toHaveBeenCalled();
        expect(entries('release.create')[0]).toMatchObject({
            result: 'failure',
            apiKeyId: KEY_ID,
            details: expect.objectContaining({ reason: 'release_exists' }),
        });
    });

    it.each(['published', 'scheduled'] as const)(
        'answers 409 release_exists for its own release once %s',
        async (state) => {
            current = release({ state });
            vi.mocked(findReleaseAt).mockResolvedValue({
                id: RELEASE_ID,
                createdByApiKey: KEY_ID,
            });

            const res = await create();

            expect(res.status).toBe(409);
            expect(((await res.json()) as CiErrorResponse).code).toBe(
                'release_exists',
            );
            expect(startUpload).not.toHaveBeenCalled();
            expect(updateBuild).not.toHaveBeenCalled();
        },
    );

    it('records an unexpected throw as an internal failure and answers 500 without the token', async () => {
        vi.mocked(createRelease).mockRejectedValue(new Error('boom'));

        const res = await create();

        expect(res.status).toBe(500);
        expect(
            audits().find(
                (e) =>
                    e.result === 'failure' &&
                    (e.details as { reason?: string }).reason === 'internal',
            ),
        ).toMatchObject({ apiKeyId: KEY_ID });
        expect(leaks()).toBe(false);
    });
});

describe('PUT /releases/{id}', () => {
    const put = (builds: unknown[], extra: object = {}) =>
        send('PUT', `/releases/${RELEASE_ID}`, {
            body: {
                changelog: 'New changelog',
                notes: 'New notes',
                builds,
                ...extra,
            },
        });

    it('keeps a verified build whose file is unchanged, and uploads only what is unverified', async () => {
        const res = await put([rigFile, docsFile]);

        expect(res.status).toBe(200);
        expect(updateBuild).not.toHaveBeenCalled();
        expect(deleteDraftBuild).not.toHaveBeenCalled();
        expect(insertBuilds).not.toHaveBeenCalled();
        const body = (await res.json()) as CiReleaseResponse;
        expect(body.uploads.map((u) => u.name)).toEqual(['docs']);
        expect(body.release.builds.find((b) => b.id === RIG_ID)?.uploaded).toBe(
            true,
        );
    });

    it.each([
        ['hash', { sha256: 'c'.repeat(64) }],
        ['size', { size: 101 }],
        ['content type', { contentType: 'application/x-tar' }],
    ])(
        'forgets a verified file whose %s changed, removes its staged object and uploads again',
        async (_what, change) => {
            const staged = stagingKey(RIG_ID, 'rig.zip');
            storage.objects.set(staged, { bytes: new Uint8Array([1]) });

            const res = await put([{ ...rigFile, ...change }, docsFile]);

            expect(res.status).toBe(200);
            expect(updateBuild).toHaveBeenCalledWith(
                db,
                RIG_ID,
                { file_name: 'rig.zip' },
                true,
            );
            expect(storage.objects.has(staged)).toBe(false);
            const body = (await res.json()) as CiReleaseResponse;
            expect(body.uploads.map((u) => u.name)).toEqual(['rig', 'docs']);
        },
    );

    it('renames a build whose file name changed', async () => {
        const res = await put([
            { ...rigFile, fileName: 'rig-2.zip' },
            docsFile,
        ]);

        expect(res.status).toBe(200);
        expect(updateBuild).toHaveBeenCalledWith(
            db,
            RIG_ID,
            { file_name: 'rig-2.zip' },
            true,
        );
    });

    it('adds a build the draft does not have, labelled from the branch', async () => {
        vi.mocked(carriedFields).mockResolvedValue({
            productName: null,
            license: null,
            labels: { extra: 'Extra pack' },
        });
        const extra = { ...rigFile, name: 'extra', fileName: 'extra.zip' };

        const res = await put([rigFile, docsFile, extra]);

        expect(res.status).toBe(200);
        expect(insertBuilds).toHaveBeenCalledWith(db, RELEASE_ID, [
            {
                build_key: 'extra',
                label: 'Extra pack',
                notes: null,
                file_name: 'extra.zip',
            },
        ]);
        const body = (await res.json()) as CiReleaseResponse;
        expect(body.uploads.map((u) => u.name)).toEqual(['docs', 'extra']);
    });

    it('deletes a build the manifest leaves out at once, with its staged files', async () => {
        const staged = stagingKey(DOCS_ID, 'docs.zip');
        storage.objects.set(staged, { bytes: new Uint8Array([1]) });

        const res = await put([rigFile]);

        expect(res.status).toBe(200);
        expect(deleteDraftBuild).toHaveBeenCalledWith(db, DOCS_ID);
        expect(storage.objects.has(staged)).toBe(false);
        const body = (await res.json()) as CiReleaseResponse;
        expect(body.release.builds.map((b) => b.buildKey)).toEqual(['rig']);
        expect(body.uploads).toEqual([]);
    });

    it('replaces the changelog and notes, and audits one release.update with the build changes', async () => {
        await put([rigFile]);

        expect(updateRelease).toHaveBeenCalledWith(db, RELEASE_ID, {
            changelog_md: 'New changelog',
            notes_md: 'New notes',
        });
        const updates = entries('release.update');
        expect(updates).toHaveLength(1);
        expect(updates[0]).toMatchObject({
            result: 'success',
            userId: null,
            apiKeyId: KEY_ID,
            details: {
                id: RELEASE_ID,
                changed: {
                    changelog: expect.objectContaining({ newLength: 13 }),
                    notes: expect.objectContaining({ newLength: 9 }),
                },
                builds: {
                    added: [],
                    changed: [],
                    removed: ['docs'],
                    kept: ['rig'],
                },
            },
        });
        expect(leaks()).toBe(false);
    });

    it('clears the notes when the manifest leaves them out', async () => {
        await send('PUT', `/releases/${RELEASE_ID}`, {
            body: { changelog: 'Old changelog', builds: [rigFile] },
        });

        expect(updateRelease).toHaveBeenCalledWith(db, RELEASE_ID, {
            notes_md: '',
        });
    });

    it('answers 404 for a release the key does not own, and changes nothing', async () => {
        vi.mocked(ownedRelease).mockResolvedValue(false);

        const res = await put([rigFile]);

        expect(res.status).toBe(404);
        expect(ownedRelease).toHaveBeenCalledWith(
            db,
            RELEASE_ID,
            expect.objectContaining({ id: KEY_ID, projectId: PROJECT_ID }),
        );
        expect(lockRelease).not.toHaveBeenCalled();
        expect(updateRelease).not.toHaveBeenCalled();
    });

    it.each(['published', 'scheduled'] as const)(
        'refuses a %s release with 409 and changes nothing',
        async (state) => {
            current = release({ state });

            const res = await put([rigFile]);

            expect(res.status).toBe(409);
            expect(((await res.json()) as CiErrorResponse).code).toBe(
                'conflict',
            );
            expect(updateRelease).not.toHaveBeenCalled();
            expect(deleteDraftBuild).not.toHaveBeenCalled();
            expect(entries('release.update')[0]).toMatchObject({
                result: 'failure',
                apiKeyId: KEY_ID,
                details: expect.objectContaining({ reason: 'published' }),
            });
        },
    );

    it('refuses a release scheduled for deletion with 409', async () => {
        current = release({ state: 'deleting' });
        expect((await put([rigFile])).status).toBe(409);
        expect(updateRelease).not.toHaveBeenCalled();
    });

    it('answers 400 for a bad body and 404 for a bad id', async () => {
        expect((await put([])).status).toBe(400);
        const res = await send('PUT', '/releases/not-an-id', {
            body: { changelog: '', builds: [rigFile] },
        });
        expect(res.status).toBe(404);
    });
});

describe('POST /releases/{id}/builds/{buildId}/upload/finish', () => {
    const FINISH = `/releases/${RELEASE_ID}/builds/${DOCS_ID}/upload/finish`;
    const bytes = new TextEncoder().encode('docs bytes');

    beforeEach(() => {
        const key = stagingKey(DOCS_ID, 'docs.zip');
        storage.objects.set(key, { bytes });
        vi.mocked(getUpload).mockResolvedValue({
            id: UPLOAD_ID,
            key,
            expectedSize: bytes.byteLength,
            contentType: ZIP,
            sha256: sha256(bytes),
            expired: false,
        });
        vi.mocked(deleteUpload).mockResolvedValue(true);
    });

    it("verifies the key's upload and records the file, audited under the key", async () => {
        const res = await send('POST', FINISH, {
            body: { uploadId: UPLOAD_ID },
        });

        expect(res.status).toBe(200);
        expect(getUpload).toHaveBeenCalledWith(db, UPLOAD_ID, {
            apiKeyId: KEY_ID,
        });
        expect(recordUpload).toHaveBeenCalledWith(db, DOCS_ID, {
            size: bytes.byteLength,
            sha256: sha256(bytes),
            contentType: ZIP,
        });
        expect(entries('release_build.upload')).toEqual([
            expect.objectContaining({
                result: 'success',
                userId: null,
                apiKeyId: KEY_ID,
                details: expect.objectContaining({
                    id: RELEASE_ID,
                    buildId: DOCS_ID,
                    stage: 'finished',
                    uploadId: UPLOAD_ID,
                }),
            }),
        ]);
    });

    it('answers 422 hash_mismatch for a file that is not the one declared', async () => {
        storage.objects.set(stagingKey(DOCS_ID, 'docs.zip'), {
            bytes: new TextEncoder().encode('docs byteZ'),
        });

        const res = await send('POST', FINISH, {
            body: { uploadId: UPLOAD_ID },
        });

        expect(res.status).toBe(422);
        expect(((await res.json()) as CiErrorResponse).code).toBe(
            'hash_mismatch',
        );
        expect(recordUpload).not.toHaveBeenCalled();
    });

    it('answers 404 for a release the key does not own, before reading the upload', async () => {
        vi.mocked(ownedRelease).mockResolvedValue(false);

        const res = await send('POST', FINISH, {
            body: { uploadId: UPLOAD_ID },
        });

        expect(res.status).toBe(404);
        expect(getUpload).not.toHaveBeenCalled();
    });

    it('answers 400 for a body without an upload id', async () => {
        const res = await send('POST', FINISH, { body: {} });
        expect(res.status).toBe(400);
    });
});

describe('POST /releases/{id}/publish', () => {
    const PUBLISH = `/releases/${RELEASE_ID}/publish`;

    beforeEach(() => {
        current = release({
            builds: [
                build(),
                docs({
                    uploaded: true,
                    sizeBytes: 50,
                    sha256: DOCS_HASH,
                    contentType: ZIP,
                }),
            ],
        });
        for (const b of current.builds) {
            const bytes = new TextEncoder().encode(b.fileName);
            storage.objects.set(stagingKey(b.id, b.fileName), { bytes });
            // Publishing checks the copied bytes against the verified hash
            b.sha256 = sha256(bytes);
        }
        vi.mocked(publishRelease).mockImplementation(async () => {
            current!.state = 'published';
            current!.publishDate = TODAY;
        });
    });

    it("publishes the key's draft today with no labels and never sets any", async () => {
        const res = await send('POST', PUBLISH);

        expect(res.status).toBe(200);
        expect(((await res.json()) as ReleaseResponse).state).toBe('published');
        expect(publishRelease).toHaveBeenCalledWith(
            db,
            RELEASE_ID,
            TODAY,
            expect.any(Array),
        );
        expect(setLabels).not.toHaveBeenCalled();
        expect(lockPublishing).toHaveBeenCalledWith(db, RELEASE_ID);
        expect(lockCdnPaths).toHaveBeenCalled();
        // The staged files were copied to the CDN
        expect(
            storage.objects.has(
                'downloads/blender/sakura-character-rig/release/R7/7.4.1/rig.zip',
            ),
        ).toBe(true);
        expect(entries('release.publish')).toEqual([
            expect.objectContaining({
                result: 'success',
                userId: null,
                apiKeyId: KEY_ID,
                username: `ci:${SLUG}/CI`,
                details: expect.objectContaining({
                    id: RELEASE_ID,
                    labels: [],
                }),
            }),
        ]);
    });

    it('refuses a draft with an unverified build as 409 not_publishable', async () => {
        current = release();

        const res = await send('POST', PUBLISH);

        expect(res.status).toBe(409);
        const body = (await res.json()) as CiErrorResponse;
        expect(body.code).toBe('not_publishable');
        expect(body.builds).toEqual(['docs']);
        expect(publishRelease).not.toHaveBeenCalled();
    });

    it('answers 404 for a release the key does not own', async () => {
        vi.mocked(ownedRelease).mockResolvedValue(false);

        const res = await send('POST', PUBLISH);

        expect(res.status).toBe(404);
        expect(publishRelease).not.toHaveBeenCalled();
        expect(audits()).toEqual([]);
    });

    it('audits a failed catalog purge under the key, without a session', async () => {
        env.CF_ZONE_ID = 'zone';
        env.CF_CACHE_PURGE_TOKEN = 'purge-token';
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('{}', { status: 500 })),
        );

        const res = await send('POST', PUBLISH);

        expect(res.status).toBe(200);
        expect(entries('catalog.cache.purge')).toEqual([
            expect.objectContaining({
                result: 'failure',
                userId: null,
                apiKeyId: KEY_ID,
            }),
        ]);
    });
});

describe('GET /releases/{id}', () => {
    it("answers the key's release in any state", async () => {
        current = release({ state: 'published' });

        const res = await send('GET', `/releases/${RELEASE_ID}`);

        expect(res.status).toBe(200);
        expect(((await res.json()) as ReleaseResponse).state).toBe('published');
        expect(audits()).toEqual([]);
    });

    it('answers 404 for a release the key does not own, the same as for one that does not exist', async () => {
        vi.mocked(ownedRelease).mockResolvedValue(false);
        const notOwned = await send('GET', `/releases/${RELEASE_ID}`);

        vi.mocked(ownedRelease).mockResolvedValue(true);
        current = null;
        const missing = await send('GET', `/releases/${RELEASE_ID}`);

        expect(notOwned.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(await notOwned.json()).toEqual(await missing.json());
    });

    it('answers 404 for an id that is not a UUID', async () => {
        expect((await send('GET', '/releases/nope')).status).toBe(404);
        expect(ownedRelease).not.toHaveBeenCalled();
    });
});
