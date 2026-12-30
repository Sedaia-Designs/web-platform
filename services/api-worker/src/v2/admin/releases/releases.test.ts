// Specs for /v2/admin/releases: projects, release create and edit, and labels.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { purgeCache } from '~/lib/cache-purge.ts';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    consumeDanger,
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import { conflictMessage, listingConflictMessage } from './errors.ts';
import { mappedBranchKeys } from './listings/sql.ts';
import {
    createProject,
    createRelease,
    getProject,
    getRelease,
    listReleases,
    listVersionedListings,
    lockProject,
    lockRelease,
    replaceListingVersions,
    setLabels,
    touchRelease,
    updateProject,
    updateRelease,
    type LockedRelease,
} from './sql.ts';
import {
    isProjectManager,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
} from './managers/sql.ts';
import type { ReleaseProjectData, ReleaseResponse } from './types.ts';

vi.mock('~/lib/cache-purge.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/lib/cache-purge.ts')>()),
    purgeCache: vi.fn(),
}));
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    consumeDanger: vi.fn(),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./listings/sql.ts', () => ({ mappedBranchKeys: vi.fn() }));
vi.mock('./managers/sql.ts', () => ({
    isProjectManager: vi.fn(),
    managedProjectIds: vi.fn(),
    projectIdBySlug: vi.fn(),
    releaseProjectId: vi.fn(),
}));
vi.mock('./sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sql.ts')>()),
    createProject: vi.fn(),
    createRelease: vi.fn(),
    getProject: vi.fn(),
    getRelease: vi.fn(),
    listProjects: vi.fn(),
    listReleases: vi.fn(),
    listVersionedListings: vi.fn(),
    lockProject: vi.fn(),
    lockRelease: vi.fn(),
    replaceListingVersions: vi.fn(),
    setLabels: vi.fn(),
    touchRelease: vi.fn(),
    updateProject: vi.fn(),
    updateRelease: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = {} as Env;
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const RELEASE_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_ID = '44444444-4444-4444-8444-444444444444';
const UPDATED_AT = '2026-12-12T10:00:00.123456+00:00';

let token: string;
let role: SessionRow['role'];

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    role = 'user';
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    // Everyone manages the project unless a spec says otherwise
    vi.mocked(isProjectManager).mockResolvedValue(true);
    vi.mocked(managedProjectIds).mockResolvedValue([PROJECT_ID]);
    vi.mocked(projectIdBySlug).mockResolvedValue(PROJECT_ID);
    vi.mocked(releaseProjectId).mockResolvedValue(PROJECT_ID);
    vi.mocked(purgeCache).mockResolvedValue({ status: 'purged' });
    vi.mocked(getSession).mockImplementation(async () => session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    ({ token } = await newSessionToken());
});

afterEach(() => {
    vi.restoreAllMocks();
});

function session(): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        avatar_key: null,
        role,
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

function project(
    overrides: Partial<ReleaseProjectData> = {},
): ReleaseProjectData {
    return {
        id: PROJECT_ID,
        slug: 'sakura-character-rig',
        name: 'Sakura Character Rig',
        cdnPrefix: 'blender/sakura-character-rig/',
        multiBuild: true,
        versionFolders: true,
        targetSoftware: 'Blender',
        repositoryUrl: null,
        gitTagFormat: 'v{version}',
        fileNameTemplate: null,
        changelogPresets: ['Added', 'Fixed'],
        updatedAt: UPDATED_AT,
        published: false,
        branches: [
            {
                key: 'release',
                prefix: 'R',
                description: 'Stable releases',
                latest: null,
                drafts: 0,
                scheduled: 0,
            },
            {
                key: 'beta',
                prefix: 'B',
                description: 'Beta builds',
                latest: null,
                drafts: 0,
                scheduled: 0,
            },
        ],
        listings: [],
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
        builds: [],
        createdByApiKey: null,
        updatedAt: UPDATED_AT,
        deleteAfter: null,
        productName: null,
        requiresVersion: null,
        requiresVersionBasis: null,
        license: null,
        changelog: '## Added\n\n- Face rig',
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
        branches: project().branches.map(({ key, prefix, description }) => ({
            key,
            prefix,
            description,
        })),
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
        env,
    );
}

/** The audit entries written, by action and result. */
function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}

describe('release routes', () => {
    it('need a session', async () => {
        const res = await createApp().request(
            '/v2/admin/releases/projects',
            { headers: { Origin: ORIGIN } },
            env,
        );
        expect(res.status).toBe(401);
    });

    it('answer 404 for an id that is not a UUID', async () => {
        const res = await send('GET', '/not-a-uuid');
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({
            code: 'not_found',
            message: 'Not found',
        });
        expect(getRelease).not.toHaveBeenCalled();
    });

    it('refuse a body over 64 KB', async () => {
        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            changelog: 'x'.repeat(70 * 1024),
        });
        expect(res.status).toBe(413);
        expect(lockRelease).not.toHaveBeenCalled();
    });
});

describe('POST /projects/{slug}/releases', () => {
    beforeEach(() => {
        vi.mocked(getProject).mockResolvedValue(project());
        vi.mocked(createRelease).mockResolvedValue(RELEASE_ID);
        vi.mocked(getRelease).mockResolvedValue(release());
    });

    it('creates a draft and answers 201', async () => {
        const res = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'release',
                version: '7.4.1',
                changelog: '\n\n## Added\n\n- Face rig\n\n',
            },
        );

        expect(res.status).toBe(201);
        expect(await res.json()).toEqual(release());
        expect(createRelease).toHaveBeenCalledWith(db, PROJECT_ID, {
            branch_key: 'release',
            version: '7.4.1',
            product_name: null,
            requires_version: null,
            requires_version_basis: null,
            license_name: null,
            changelog_md: '## Added\n\n- Face rig',
            notes_md: '',
        });
        expect(audits()).toMatchObject([
            {
                action: 'release.create',
                result: 'success',
                details: { id: RELEASE_ID, version: '7.4.1' },
            },
        ]);
    });

    it("drops the branch's prefix from the version", async () => {
        const res = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'beta',
                version: 'B7.5.0-rc.1',
            },
        );

        expect(res.status).toBe(201);
        expect(createRelease).toHaveBeenCalledWith(
            db,
            PROJECT_ID,
            expect.objectContaining({
                branch_key: 'beta',
                version: '7.5.0-rc.1',
            }),
        );
    });

    it("refuses another branch's prefix", async () => {
        const res = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'release',
                version: 'B7.4.1',
            },
        );

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: 'invalid_request' });
        expect(createRelease).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { action: 'release.create', result: 'failure' },
        ]);
    });

    it.each(['7.4', '07.4.1', '7.4.1+build', '1.0.0-beta..1', 'latest'])(
        'refuses the version %j',
        async (version) => {
            const res = await send(
                'POST',
                '/projects/sakura-character-rig/releases',
                { branchKey: 'release', version },
            );

            expect(res.status).toBe(400);
            expect(createRelease).not.toHaveBeenCalled();
        },
    );

    it('refuses a branch the project lacks', async () => {
        const res = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'nightly',
                version: '1.0.0',
            },
        );

        expect(res.status).toBe(400);
        expect(createRelease).not.toHaveBeenCalled();
    });

    it('answers 409 for a version the branch already has', async () => {
        vi.mocked(createRelease).mockRejectedValue(
            pgError('23505', 'releases_project_id_branch_key_version_key'),
        );

        const res = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'release',
                version: 'R7.4.1',
            },
        );

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            code: 'conflict',
            message: 'This branch already has a release with this version.',
        });
        expect(audits()).toMatchObject([
            {
                action: 'release.create',
                result: 'failure',
                details: { reason: 'conflict', version: '7.4.1' },
            },
        ]);
    });

    it('refuses a changelog over 32 KB, measured once trimmed', async () => {
        const fits = `  ${'é'.repeat(16 * 1024)}  `;
        const ok = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'release',
                version: '7.4.1',
                changelog: fits,
            },
        );
        expect(ok.status).toBe(201);

        const res = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'release',
                version: '7.4.1',
                changelog: `${'é'.repeat(16 * 1024)}x`,
            },
        );
        expect(res.status).toBe(400);
    });

    it('refuses notes over 16 KB', async () => {
        const res = await send(
            'POST',
            '/projects/sakura-character-rig/releases',
            {
                branchKey: 'release',
                version: '7.4.1',
                notes: 'x'.repeat(16 * 1024 + 1),
            },
        );
        expect(res.status).toBe(400);
    });

    it('answers 404 for an unknown project', async () => {
        vi.mocked(getProject).mockResolvedValue(null);

        const res = await send('POST', '/projects/nothing/releases', {
            branchKey: 'release',
            version: '1.0.0',
        });

        expect(res.status).toBe(404);
    });
});

describe('PATCH /{id}', () => {
    it('saves only the fields that changed and audits the changelog by length and headings', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getRelease).mockResolvedValue(
            release({
                changelog: '## Added\n\n- Face rig\n\n## Fixed\n\n- Eyes',
            }),
        );

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            changelog: '## Added\n\n- Face rig\n\n## Fixed\n\n- Eyes\n',
            license: 'GPL-3.0',
            notes: '',
        });

        expect(res.status).toBe(200);
        expect(lockRelease).toHaveBeenCalledWith(db, RELEASE_ID, UPDATED_AT);
        expect(updateRelease).toHaveBeenCalledWith(db, RELEASE_ID, {
            license_name: 'GPL-3.0',
            changelog_md: '## Added\n\n- Face rig\n\n## Fixed\n\n- Eyes',
        });
        expect(audits()[0]).toMatchObject({
            action: 'release.update',
            result: 'success',
            details: {
                changed: {
                    license: { old: null, new: 'GPL-3.0' },
                    changelog: {
                        oldLength: 20,
                        newLength: 38,
                        headingsAdded: ['Fixed'],
                        headingsRemoved: [],
                    },
                },
            },
        });
    });

    it('answers 409 stale_row when the release changed since it was loaded', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({}, false));

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            notes: 'New',
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
        expect(updateRelease).not.toHaveBeenCalled();
    });

    it("changes a draft's version, dropping its prefix", async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(getRelease).mockResolvedValue(release({ version: '7.4.2' }));

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            version: 'R7.4.2',
        });

        expect(res.status).toBe(200);
        expect(updateRelease).toHaveBeenCalledWith(db, RELEASE_ID, {
            version: '7.4.2',
        });
    });

    it("checks a draft's moved version against its new branch's prefix", async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            branchKey: 'beta',
            version: 'R7.4.1',
        });

        expect(res.status).toBe(400);
        expect(updateRelease).not.toHaveBeenCalled();
    });

    it('answers 409 for a version the branch already has', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());
        vi.mocked(updateRelease).mockRejectedValue(
            pgError('23505', 'releases_project_id_branch_key_version_key'),
        );

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            version: '7.4.0',
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'conflict' });
    });

    it.each(['scheduled', 'published', 'hidden'] as const)(
        "locks a %s release's version and branch",
        async (state) => {
            vi.mocked(lockRelease).mockResolvedValue(locked({ state }));

            for (const edit of [{ version: '7.4.2' }, { branchKey: 'beta' }]) {
                const res = await send('PATCH', `/${RELEASE_ID}`, {
                    updatedAt: UPDATED_AT,
                    ...edit,
                });
                expect(res.status).toBe(409);
            }
            expect(updateRelease).not.toHaveBeenCalled();
        },
    );

    it('accepts the unchanged version of a published release with other edits', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published' }),
        );
        vi.mocked(getRelease).mockResolvedValue(
            release({ state: 'published' }),
        );

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            version: 'R7.4.1',
            notes: 'Install from the add-on preferences',
        });

        expect(res.status).toBe(200);
        expect(updateRelease).toHaveBeenCalledWith(db, RELEASE_ID, {
            notes_md: 'Install from the add-on preferences',
        });
    });

    it('hides only a published release', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ state: 'draft' }));
        const draft = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            hidden: true,
        });
        expect(draft.status).toBe(409);

        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published' }),
        );
        vi.mocked(getRelease).mockResolvedValue(release({ state: 'hidden' }));
        const live = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            hidden: true,
        });
        expect(live.status).toBe(200);
        expect(updateRelease).toHaveBeenCalledWith(db, RELEASE_ID, {
            hidden: true,
        });
    });

    it('refuses a release scheduled for deletion', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ state: 'deleting' }));

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            notes: 'x',
        });

        expect(res.status).toBe(409);
        expect(updateRelease).not.toHaveBeenCalled();
    });

    it('needs updatedAt', async () => {
        const res = await send('PATCH', `/${RELEASE_ID}`, { notes: 'x' });

        expect(res.status).toBe(400);
        expect(lockRelease).not.toHaveBeenCalled();
    });

    it('writes nothing when nothing changed', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked());

        const res = await send('PATCH', `/${RELEASE_ID}`, {
            updatedAt: UPDATED_AT,
            changelog: '## Added\n\n- Face rig',
        });

        expect(res.status).toBe(200);
        expect(updateRelease).not.toHaveBeenCalled();
    });
});

describe('listing versions', () => {
    const RIG = '55555555-5555-4555-8555-555555555555';
    const FREE = '66666666-6666-4666-8666-666666666666';
    const SWITCHED_OFF = '77777777-7777-4777-8777-777777777777';

    beforeEach(() => {
        vi.mocked(getProject).mockResolvedValue(project());
        vi.mocked(lockProject).mockResolvedValue({
            project: project(),
            current: true,
        });
        vi.mocked(listVersionedListings).mockResolvedValue([
            { id: RIG, perReleaseVersions: true, versionScheme: 'semver' },
            { id: FREE, perReleaseVersions: true, versionScheme: 'free' },
            {
                id: SWITCHED_OFF,
                perReleaseVersions: false,
                versionScheme: 'semver',
            },
        ]);
        vi.mocked(createRelease).mockResolvedValue(RELEASE_ID);
    });

    describe('on create', () => {
        const path = '/projects/sakura-character-rig/releases';
        const create = (listingVersions: unknown) =>
            send('POST', path, {
                branchKey: 'release',
                version: '7.4.1',
                listingVersions,
            });

        it('records them under the first lock of the project and audits them', async () => {
            vi.mocked(getRelease).mockResolvedValue(
                release({
                    listingVersions: [{ listingId: RIG, version: '3.1.0' }],
                }),
            );

            const res = await create([
                { listingId: RIG, version: ' 3.1.0 ' },
                { listingId: FREE, version: '' },
            ]);

            expect(res.status).toBe(201);
            expect(lockProject).toHaveBeenCalledWith(
                db,
                'sakura-character-rig',
                UPDATED_AT,
            );
            expect(replaceListingVersions).toHaveBeenCalledWith(
                db,
                { id: RELEASE_ID, projectId: PROJECT_ID },
                [{ listingId: RIG, version: '3.1.0' }],
            );
            expect(audits()).toMatchObject([
                {
                    action: 'release.create',
                    result: 'success',
                    details: {
                        listingVersions: [{ listingId: RIG, version: '3.1.0' }],
                    },
                },
            ]);
        });

        it('takes no lock and writes no rows when none are sent', async () => {
            vi.mocked(getRelease).mockResolvedValue(release());

            const res = await send('POST', path, {
                branchKey: 'release',
                version: '7.4.1',
            });

            expect(res.status).toBe(201);
            expect(lockProject).not.toHaveBeenCalled();
            expect(replaceListingVersions).not.toHaveBeenCalled();
        });

        it.each([
            [
                'a listing of another project',
                [{ listingId: OTHER_ID, version: '1.0.0' }],
            ],
            [
                'a listing without per-release versions',
                [{ listingId: SWITCHED_OFF, version: '1.0.0' }],
            ],
            [
                'a listing twice',
                [
                    { listingId: RIG, version: '1.0.0' },
                    { listingId: RIG, version: '1.0.1' },
                ],
            ],
            [
                'a non-semver version of a semver listing',
                [{ listingId: RIG, version: 'v3.1' }],
            ],
            [
                'a version with whitespace',
                [{ listingId: FREE, version: '3 1' }],
            ],
            [
                'a version over 64 characters',
                [{ listingId: FREE, version: 'x'.repeat(65) }],
            ],
        ])('refuses %s with 400 and creates nothing', async (_name, sent) => {
            const res = await create(sent);

            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({ code: 'invalid_request' });
            expect(createRelease).not.toHaveBeenCalled();
            expect(replaceListingVersions).not.toHaveBeenCalled();
            expect(audits()).toMatchObject([
                { result: 'failure', details: { reason: 'invalid_request' } },
            ]);
        });

        it('accepts any text without spaces for a free listing', async () => {
            vi.mocked(getRelease).mockResolvedValue(release());

            const res = await create([{ listingId: FREE, version: 'v3.1' }]);

            expect(res.status).toBe(201);
            expect(replaceListingVersions).toHaveBeenCalledWith(
                db,
                { id: RELEASE_ID, projectId: PROJECT_ID },
                [{ listingId: FREE, version: 'v3.1' }],
            );
        });
    });

    describe('on edit', () => {
        const edit = (listingVersions: unknown, extra = {}) =>
            send('PATCH', `/${RELEASE_ID}`, {
                updatedAt: UPDATED_AT,
                listingVersions,
                ...extra,
            });

        it('replaces them alone, bumping the release, auditing the change and purging a published one', async () => {
            vi.mocked(lockRelease).mockResolvedValue(
                locked({ state: 'published' }),
            );
            vi.mocked(getRelease).mockResolvedValue(
                release({
                    state: 'published',
                    listingVersions: [{ listingId: RIG, version: '3.1.0' }],
                }),
            );

            const res = await edit([{ listingId: RIG, version: '3.1.0' }]);

            expect(res.status).toBe(200);
            expect(lockRelease).toHaveBeenCalledWith(
                db,
                RELEASE_ID,
                UPDATED_AT,
            );
            expect(updateRelease).not.toHaveBeenCalled();
            expect(replaceListingVersions).toHaveBeenCalledWith(
                db,
                { id: RELEASE_ID, projectId: PROJECT_ID },
                [{ listingId: RIG, version: '3.1.0' }],
            );
            expect(touchRelease).toHaveBeenCalledWith(db, RELEASE_ID);
            expect(audits()).toMatchObject([
                {
                    action: 'release.update',
                    result: 'success',
                    details: {
                        changed: {
                            listingVersions: {
                                old: [],
                                new: [{ listingId: RIG, version: '3.1.0' }],
                            },
                        },
                    },
                },
            ]);
            expect(purgeCache).toHaveBeenCalledExactlyOnceWith(env, {
                tags: ['catalog-releases-sakura-character-rig'],
                keys: [],
            });
        });

        it('does not purge a draft', async () => {
            vi.mocked(lockRelease).mockResolvedValue(locked());
            vi.mocked(getRelease).mockResolvedValue(release());

            const res = await edit([{ listingId: RIG, version: '3.1.0' }]);

            expect(res.status).toBe(200);
            expect(touchRelease).toHaveBeenCalledOnce();
            expect(purgeCache).not.toHaveBeenCalled();
        });

        it('removes the version of a listing sent blank, or left out', async () => {
            vi.mocked(lockRelease).mockResolvedValue(
                locked({
                    listingVersions: [
                        { listingId: RIG, version: '3.1.0' },
                        { listingId: FREE, version: 'v2' },
                    ],
                }),
            );
            vi.mocked(getRelease).mockResolvedValue(release());

            await edit([{ listingId: RIG, version: '  ' }]);

            expect(replaceListingVersions).toHaveBeenCalledWith(
                db,
                { id: RELEASE_ID, projectId: PROJECT_ID },
                [],
            );
            expect(audits()[0]).toMatchObject({
                details: {
                    changed: {
                        listingVersions: {
                            old: [
                                { listingId: RIG, version: '3.1.0' },
                                { listingId: FREE, version: 'v2' },
                            ],
                            new: [],
                        },
                    },
                },
            });
        });

        it('writes nothing when the versions are the ones recorded, ignoring a switched-off listing', async () => {
            vi.mocked(lockRelease).mockResolvedValue(
                locked({
                    listingVersions: [
                        { listingId: SWITCHED_OFF, version: '9.9.9' },
                        { listingId: RIG, version: '3.1.0' },
                    ],
                }),
            );

            const res = await edit([{ listingId: RIG, version: '3.1.0' }]);

            expect(res.status).toBe(200);
            expect(replaceListingVersions).not.toHaveBeenCalled();
            expect(touchRelease).not.toHaveBeenCalled();
            expect(purgeCache).not.toHaveBeenCalled();
        });

        it('also writes the other fields sent, once', async () => {
            vi.mocked(lockRelease).mockResolvedValue(locked());
            vi.mocked(getRelease).mockResolvedValue(release());

            await edit([{ listingId: RIG, version: '3.1.0' }], { notes: 'x' });

            expect(updateRelease).toHaveBeenCalledWith(db, RELEASE_ID, {
                notes_md: 'x',
            });
            expect(replaceListingVersions).toHaveBeenCalledOnce();
            expect(audits()[0]).toMatchObject({
                details: {
                    changed: {
                        notes: expect.anything(),
                        listingVersions: expect.anything(),
                    },
                },
            });
        });

        it('leaves them alone when listingVersions is left out', async () => {
            vi.mocked(lockRelease).mockResolvedValue(locked());
            vi.mocked(getRelease).mockResolvedValue(release());

            await send('PATCH', `/${RELEASE_ID}`, {
                updatedAt: UPDATED_AT,
                notes: 'x',
            });

            expect(lockProject).not.toHaveBeenCalled();
            expect(replaceListingVersions).not.toHaveBeenCalled();
            expect(touchRelease).not.toHaveBeenCalled();
        });

        it('answers 409 stale_row for an out-of-date copy, writing nothing', async () => {
            vi.mocked(lockRelease).mockResolvedValue(locked({}, false));

            const res = await edit([{ listingId: RIG, version: '3.1.0' }]);

            expect(res.status).toBe(409);
            expect(await res.json()).toMatchObject({ code: 'stale_row' });
            expect(replaceListingVersions).not.toHaveBeenCalled();
            expect(touchRelease).not.toHaveBeenCalled();
        });

        it.each([
            [
                'a listing of another project',
                [{ listingId: OTHER_ID, version: '1.0.0' }],
            ],
            [
                'a listing without per-release versions',
                [{ listingId: SWITCHED_OFF, version: '1.0.0' }],
            ],
            [
                'a listing twice',
                [
                    { listingId: FREE, version: 'a' },
                    { listingId: FREE, version: 'b' },
                ],
            ],
            [
                'a non-semver version of a semver listing',
                [{ listingId: RIG, version: '3.1' }],
            ],
            [
                'a version with whitespace',
                [{ listingId: FREE, version: '3 1' }],
            ],
            [
                'a version over 64 characters',
                [{ listingId: FREE, version: 'x'.repeat(65) }],
            ],
        ])('refuses %s with 400 and writes nothing', async (_name, sent) => {
            vi.mocked(lockRelease).mockResolvedValue(locked());

            const res = await edit(sent, { notes: 'x' });

            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({ code: 'invalid_request' });
            expect(updateRelease).not.toHaveBeenCalled();
            expect(replaceListingVersions).not.toHaveBeenCalled();
            expect(touchRelease).not.toHaveBeenCalled();
            expect(purgeCache).not.toHaveBeenCalled();
        });
    });
});

describe('PUT /{id}/labels', () => {
    it('moves Latest from the release holding it', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published', labels: ['lts'] }),
        );
        vi.mocked(setLabels).mockResolvedValue({ latest: OTHER_ID });
        vi.mocked(getRelease).mockResolvedValue(
            release({ state: 'published', labels: ['latest', 'lts'] }),
        );

        const res = await send('PUT', `/${RELEASE_ID}/labels`, {
            labels: ['lts', 'latest', 'latest'],
        });

        expect(res.status).toBe(200);
        expect(((await res.json()) as ReleaseResponse).labels).toEqual([
            'latest',
            'lts',
        ]);
        expect(setLabels).toHaveBeenCalledWith(
            db,
            { id: RELEASE_ID, projectId: PROJECT_ID, branchKey: 'release' },
            ['latest', 'lts'],
            USER_ID,
        );
        expect(audits()).toMatchObject([
            {
                action: 'release_label.set',
                result: 'success',
                details: {
                    added: ['latest'],
                    removed: [],
                    movedFrom: { latest: OTHER_ID },
                },
            },
        ]);
    });

    it('moves the label inside the transaction that sets it', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published' }),
        );
        vi.mocked(getRelease).mockResolvedValue(
            release({ state: 'published' }),
        );
        vi.mocked(setLabels).mockResolvedValue({});
        let inTransaction = false;
        vi.mocked(transaction).mockImplementation(async (_db, work) => {
            inTransaction = true;
            try {
                return await work();
            } finally {
                inTransaction = false;
            }
        });
        vi.mocked(setLabels).mockImplementation(async () => {
            expect(inTransaction).toBe(true);
            return {};
        });

        await send('PUT', `/${RELEASE_ID}/labels`, { labels: ['recommended'] });

        expect(setLabels).toHaveBeenCalledOnce();
    });

    it('refuses Latest together with Deprecated', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published' }),
        );

        const res = await send('PUT', `/${RELEASE_ID}/labels`, {
            labels: ['latest', 'deprecated'],
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
            code: 'invalid_request',
            message: "A release can't be both Latest and Deprecated.",
        });
        expect(setLabels).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { action: 'release_label.set', result: 'failure' },
        ]);
    });

    it('refuses deprecating the Latest release unless Latest comes off', async () => {
        vi.mocked(lockRelease).mockResolvedValue(
            locked({ state: 'published', labels: ['latest'] }),
        );

        const kept = await send('PUT', `/${RELEASE_ID}/labels`, {
            labels: ['latest', 'deprecated'],
        });
        expect(kept.status).toBe(400);

        vi.mocked(setLabels).mockResolvedValue({});
        vi.mocked(getRelease).mockResolvedValue(
            release({ state: 'published', labels: ['deprecated'] }),
        );
        const swapped = await send('PUT', `/${RELEASE_ID}/labels`, {
            labels: ['deprecated'],
        });
        expect(swapped.status).toBe(200);
        expect(setLabels).toHaveBeenCalledOnce();
    });

    it('refuses any label on a draft', async () => {
        vi.mocked(lockRelease).mockResolvedValue(locked({ state: 'draft' }));

        const res = await send('PUT', `/${RELEASE_ID}/labels`, {
            labels: ['lts'],
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'conflict' });
        expect(setLabels).not.toHaveBeenCalled();
    });

    it('refuses an unknown label', async () => {
        const res = await send('PUT', `/${RELEASE_ID}/labels`, {
            labels: ['stable'],
        });

        expect(res.status).toBe(400);
        expect(lockRelease).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown release', async () => {
        vi.mocked(lockRelease).mockResolvedValue(null);

        const res = await send('PUT', `/${RELEASE_ID}/labels`, { labels: [] });

        expect(res.status).toBe(404);
    });
});

describe('POST /projects', () => {
    const body = {
        slug: 'test-app',
        name: 'Test App',
        cdnPrefix: 'apps/test-app/',
        multiBuild: false,
        versionFolders: false,
        targetSoftware: '',
        repositoryUrl: null,
        gitTagFormat: 'v{version}',
        fileNameTemplate: null,
        changelogPresets: ['Added', 'Added'],
        branches: [{ key: 'stable', prefix: 'S', description: '' }],
    };

    it('needs a sudoer', async () => {
        const res = await send('POST', '/projects', body);

        expect(res.status).toBe(403);
        expect(createProject).not.toHaveBeenCalled();
    });

    it('creates a project with its branches', async () => {
        role = 'sudoer';
        vi.mocked(createProject).mockResolvedValue(PROJECT_ID);
        vi.mocked(getProject).mockResolvedValue(project({ slug: 'test-app' }));

        const res = await send('POST', '/projects', body);

        expect(res.status).toBe(201);
        expect(createProject).toHaveBeenCalledWith(db, {
            ...body,
            targetSoftware: null,
            changelogPresets: ['Added'],
        });
    });

    it('refuses two branches with one prefix', async () => {
        role = 'sudoer';

        const res = await send('POST', '/projects', {
            ...body,
            branches: [
                { key: 'stable', prefix: 'S', description: '' },
                { key: 'snapshot', prefix: 'S', description: '' },
            ],
        });

        expect(res.status).toBe(400);
        expect(createProject).not.toHaveBeenCalled();
    });

    it('refuses a git tag format without {version}', async () => {
        role = 'sudoer';

        const res = await send('POST', '/projects', {
            ...body,
            gitTagFormat: 'release-{prefix}',
        });

        expect(res.status).toBe(400);
    });

    it('answers 409 for a slug another project has', async () => {
        role = 'sudoer';
        vi.mocked(createProject).mockRejectedValue(
            pgError('23505', 'release_projects_slug_key'),
        );

        const res = await send('POST', '/projects', body);

        expect(res.status).toBe(409);
    });
});

describe('PATCH /projects/{slug}', () => {
    function edit(overrides: Record<string, unknown> = {}) {
        const { id, updatedAt, published, branches, listings, ...settings } =
            project();
        void id;
        void published;
        void listings;
        return {
            ...settings,
            updatedAt,
            branches: branches.map(({ key, prefix, description }) => ({
                key,
                prefix,
                description,
            })),
            ...overrides,
        };
    }

    beforeEach(() => {
        role = 'sudoer';
        vi.mocked(mappedBranchKeys).mockResolvedValue([]);
    });

    it('saves the settings and audits what changed', async () => {
        vi.mocked(lockProject).mockResolvedValue({
            project: project(),
            current: true,
        });
        vi.mocked(getProject).mockResolvedValue(project({ name: 'SACR' }));

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            edit({ name: 'SACR' }),
        );

        expect(res.status).toBe(200);
        expect(updateProject).toHaveBeenCalledOnce();
        expect(consumeDanger).not.toHaveBeenCalled();
        expect(audits()[0]).toMatchObject({
            action: 'release_project.update',
            result: 'success',
            details: {
                changed: { name: { old: 'Sakura Character Rig', new: 'SACR' } },
            },
        });
    });

    it('lets a user who manages the project save it', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(true);
        vi.mocked(lockProject).mockResolvedValue({
            project: project(),
            current: true,
        });
        vi.mocked(getProject).mockResolvedValue(project({ name: 'SACR' }));

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            edit({ name: 'SACR' }),
        );

        expect(res.status).toBe(200);
        expect(isProjectManager).toHaveBeenCalledWith(db, USER_ID, PROJECT_ID);
        expect(updateProject).toHaveBeenCalledOnce();
    });

    it('answers 403 to a user who does not manage it, audited denied', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            edit({ name: 'SACR' }),
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden' });
        expect(lockProject).not.toHaveBeenCalled();
        expect(updateProject).not.toHaveBeenCalled();
        expect(audits()[0]).toMatchObject({
            action: 'release_project.update',
            result: 'denied',
            details: { reason: 'forbidden' },
        });
    });

    it('answers 404 for an unknown project before any 403', async () => {
        role = 'user';
        vi.mocked(projectIdBySlug).mockResolvedValue(null);

        const res = await send('PATCH', '/projects/nope', edit());

        expect(res.status).toBe(404);
        expect(updateProject).not.toHaveBeenCalled();
    });

    it('needs a password confirmation to change a path before publishing', async () => {
        vi.mocked(lockProject).mockResolvedValue({
            project: project(),
            current: true,
        });
        vi.mocked(consumeDanger).mockResolvedValue(false);

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            edit({ cdnPrefix: 'blender/sacr/' }),
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Confirmation required' });
        expect(updateProject).not.toHaveBeenCalled();
    });

    it('locks paths and branch prefixes once a release is published', async () => {
        vi.mocked(lockProject).mockResolvedValue({
            project: project({ published: true }),
            current: true,
        });
        vi.mocked(consumeDanger).mockResolvedValue(true);

        const branches = edit().branches;
        for (const change of [
            { cdnPrefix: 'blender/sacr/' },
            { versionFolders: false },
            { slug: 'sacr' },
            { branches: [{ ...branches[0], prefix: 'S' }, branches[1]] },
        ]) {
            const res = await send(
                'PATCH',
                '/projects/sakura-character-rig',
                edit(change),
            );
            expect(res.status).toBe(409);
        }
        expect(updateProject).not.toHaveBeenCalled();
    });

    it('answers 409 stale_row for an out-of-date copy', async () => {
        vi.mocked(lockProject).mockResolvedValue({
            project: project(),
            current: false,
        });

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            edit(),
        );

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'stale_row' });
    });

    it('answers 409 when a removed branch has releases', async () => {
        vi.mocked(lockProject).mockResolvedValue({
            project: project(),
            current: true,
        });
        vi.mocked(updateProject).mockRejectedValue(
            pgError('23503', 'releases_project_id_branch_key_fkey'),
        );

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            edit({ branches: [edit().branches[0]] }),
        );

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            code: 'conflict',
            message: "A branch that has releases can't be removed.",
        });
    });
});

describe('PATCH /projects/{slug} with listings', () => {
    function removingBeta() {
        const { id, updatedAt, published, branches, listings, ...settings } =
            project();
        void id;
        void published;
        void listings;
        return {
            ...settings,
            updatedAt,
            branches: [
                {
                    key: 'release',
                    prefix: 'R',
                    description: branches[0]!.description,
                },
            ],
        };
    }

    beforeEach(() => {
        role = 'sudoer';
        vi.mocked(lockProject).mockResolvedValue({
            project: project(),
            current: true,
        });
    });

    it('answers 409 when a removed branch is mapped by a listing', async () => {
        vi.mocked(mappedBranchKeys).mockResolvedValue(['beta']);

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            removingBeta(),
        );

        expect(res.status).toBe(409);
        const body = (await res.json()) as { code: string; message: string };
        expect(body.code).toBe('conflict');
        expect(body.message).toContain('"beta"');
        expect(body.message).toContain('channel mapping');
        expect(mappedBranchKeys).toHaveBeenCalledWith(db, PROJECT_ID, ['beta']);
        expect(updateProject).not.toHaveBeenCalled();
        expect(consumeDanger).not.toHaveBeenCalled();
    });

    it('saves a branch removal no listing maps', async () => {
        vi.mocked(mappedBranchKeys).mockResolvedValue([]);
        vi.mocked(getProject).mockResolvedValue(project());

        const res = await send(
            'PATCH',
            '/projects/sakura-character-rig',
            removingBeta(),
        );

        expect(res.status).toBe(200);
        expect(updateProject).toHaveBeenCalledOnce();
    });

    it("doesn't look for mappings when no branch is removed", async () => {
        vi.mocked(getProject).mockResolvedValue(project());
        const { id, published, listings, branches, ...settings } = project();
        void id;
        void published;
        void listings;

        const res = await send('PATCH', '/projects/sakura-character-rig', {
            ...settings,
            branches: branches.map(({ key, prefix, description }) => ({
                key,
                prefix,
                description,
            })),
        });

        expect(res.status).toBe(200);
        expect(mappedBranchKeys).not.toHaveBeenCalled();
    });
});

describe('GET /projects/{slug}/releases', () => {
    it("lists the project's releases", async () => {
        vi.mocked(getProject).mockResolvedValue(project());
        vi.mocked(listReleases).mockResolvedValue([release()]);

        const res = await send(
            'GET',
            '/projects/sakura-character-rig/releases',
        );

        expect(res.status).toBe(200);
        expect(listReleases).toHaveBeenCalledWith(db, PROJECT_ID);
    });
});

describe('conflictMessage', () => {
    it('names known constraint errors and passes over the rest', () => {
        expect(
            conflictMessage(
                pgError('23505', 'releases_project_id_branch_key_version_key'),
            ),
        ).toBe('This branch already has a release with this version.');
        expect(conflictMessage(pgError('23505', 'some_other_key'))).toBeNull();
        expect(conflictMessage(pgError('42P01', 'releases_pkey'))).toBeNull();
        expect(conflictMessage(new Error('boom'))).toBeNull();
    });
});

describe('listingConflictMessage', () => {
    it('names the platform and identity constraint only', () => {
        expect(
            listingConflictMessage(
                pgError('23505', 'release_listings_platform_identity_key'),
            ),
        ).toBe('This listing is already on a project.');
        expect(
            listingConflictMessage(
                pgError('23505', 'release_projects_slug_key'),
            ),
        ).toBeNull();
        expect(
            listingConflictMessage(
                pgError('23503', 'release_listings_platform_identity_key'),
            ),
        ).toBeNull();
        expect(listingConflictMessage(new Error('boom'))).toBeNull();
    });
});
