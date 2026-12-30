// Specs for the manage check on release writes, and `canManage` on project answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../../lib/client.ts';
import {
    consumeDanger,
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../../lib/sql.ts';
import { newSessionToken } from '../../lib/tokens.ts';
import {
    createProject,
    getProject,
    listProjects,
    lockProject,
    lockRelease,
    updateProject,
} from '../sql.ts';
import type { ReleaseProjectData } from '../types.ts';
import {
    isProjectManager,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
} from './sql.ts';

vi.mock('~/lib/cache-purge.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/lib/cache-purge.ts')>()),
    purgeCache: vi.fn(),
}));
vi.mock('../../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/sql.ts')>()),
    consumeDanger: vi.fn(),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('../sql.ts');
vi.mock('../listings/sql.ts');
vi.mock('./sql.ts');

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = {} as Env;
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const OTHER_PROJECT_ID = '55555555-5555-4555-8555-555555555555';
const RELEASE_ID = '33333333-3333-4333-8333-333333333333';
const BUILD_ID = '44444444-4444-4444-8444-444444444444';
const LISTING_ID = '66666666-6666-4666-8666-666666666666';
const SLUG = 'sakura-character-rig';
const R = `/${RELEASE_ID}`;
const L = `/projects/${SLUG}/listings`;

let token: string;
let role: SessionRow['role'];

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    role = 'user';
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    vi.mocked(getSession).mockImplementation(async () => session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(releaseProjectId).mockResolvedValue(PROJECT_ID);
    vi.mocked(projectIdBySlug).mockResolvedValue(PROJECT_ID);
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

function send(method: string, path: string, body: unknown = {}) {
    return createApp().request(
        `/v2/admin/releases${path}`,
        {
            method,
            headers: {
                Origin: ORIGIN,
                Cookie: `${COOKIE}=${token}`,
                'Content-Type': 'application/json',
            },
            body: method === 'GET' ? undefined : JSON.stringify(body),
        },
        env,
    );
}

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}

function project(
    overrides: Partial<ReleaseProjectData> = {},
): ReleaseProjectData {
    return {
        id: PROJECT_ID,
        slug: SLUG,
        name: 'Sakura Character Rig',
        cdnPrefix: 'blender/sakura-character-rig/',
        multiBuild: true,
        versionFolders: true,
        targetSoftware: 'Blender',
        repositoryUrl: null,
        gitTagFormat: 'v{version}',
        fileNameTemplate: null,
        changelogPresets: [],
        updatedAt: '2026-12-12T10:00:00.123456+00:00',
        published: false,
        branches: [],
        listings: [],
        ...overrides,
    };
}

/** Every release write, with the audit action it sets up. */
const WRITES: [string, string, string, string][] = [
    [
        'POST',
        `/projects/${SLUG}/releases`,
        'release.create',
        'create a release',
    ],
    ['PATCH', R, 'release.update', 'edit a release'],
    ['PUT', `${R}/labels`, 'release_label.set', 'set labels'],
    ['POST', `${R}/builds`, 'release_build.create', 'add a build'],
    ['PUT', `${R}/builds/order`, 'release_build.update', 'order builds'],
    [
        'PATCH',
        `${R}/builds/${BUILD_ID}`,
        'release_build.update',
        'edit a build',
    ],
    [
        'POST',
        `${R}/builds/${BUILD_ID}/upload`,
        'release_build.upload',
        'start an upload',
    ],
    [
        'POST',
        `${R}/builds/${BUILD_ID}/upload/finish`,
        'release_build.upload',
        'finish an upload',
    ],
    ['POST', `${R}/publish`, 'release.publish', 'publish a release'],
    [
        'POST',
        `${R}/builds/${BUILD_ID}/publish`,
        'release_build.publish',
        'publish a build',
    ],
    ['POST', `${R}/unschedule`, 'release.unschedule', 'unschedule'],
    ['DELETE', R, 'release.delete', 'delete a release'],
    ['POST', `${R}/restore`, 'release.restore', 'restore a release'],
    [
        'DELETE',
        `${R}/builds/${BUILD_ID}`,
        'release_build.delete',
        'delete a build',
    ],
    [
        'POST',
        `${R}/builds/${BUILD_ID}/restore`,
        'release_build.restore',
        'restore a build',
    ],
    ['POST', L, 'release_listing.create', 'create a listing'],
    ['PUT', `${L}/order`, 'release_listing.update', 'order listings'],
    ['PATCH', `${L}/${LISTING_ID}`, 'release_listing.update', 'edit a listing'],
    [
        'POST',
        `${L}/${LISTING_ID}/sync`,
        'release_listing.sync',
        'sync a listing',
    ],
    ['DELETE', `${L}/${LISTING_ID}`, 'release_listing.delete', 'delete one'],
];

describe('a user without a grant', () => {
    beforeEach(() => {
        vi.mocked(isProjectManager).mockResolvedValue(false);
    });

    it.each(WRITES)(
        'is answered 403 and audited as denied by %s %s',
        async (method, path, action) => {
            const res = await send(method, path);

            expect(res.status).toBe(403);
            expect(await res.json()).toMatchObject({ error: 'Forbidden' });
            expect(isProjectManager).toHaveBeenCalledWith(
                db,
                USER_ID,
                PROJECT_ID,
            );
            expect(audits()).toMatchObject([
                { action, result: 'denied', details: { reason: 'forbidden' } },
            ]);
            expect(transaction).not.toHaveBeenCalled();
            expect(lockRelease).not.toHaveBeenCalled();
            expect(createProject).not.toHaveBeenCalled();
        },
    );

    it('is still refused project writes as a non-sudoer', async () => {
        const res = await send('POST', '/projects');
        expect(res.status).toBe(403);
        expect(createProject).not.toHaveBeenCalled();
        expect(updateProject).not.toHaveBeenCalled();
    });
});

describe('a missing release or project', () => {
    it.each(WRITES.filter(([, path]) => path.startsWith(R)))(
        'is answered 404, not 403, by %s %s',
        async (method, path) => {
            vi.mocked(releaseProjectId).mockResolvedValue(null);

            const res = await send(method, path);

            expect(res.status).toBe(404);
            expect(isProjectManager).not.toHaveBeenCalled();
            expect(audits()).toEqual([]);
        },
    );

    it.each(WRITES.filter(([, path]) => path.startsWith('/projects/')))(
        'is answered 404, not 403, by %s %s',
        async (method, path) => {
            vi.mocked(projectIdBySlug).mockResolvedValue(null);

            const res = await send(method, path);

            expect(res.status).toBe(404);
            expect(isProjectManager).not.toHaveBeenCalled();
            expect(audits()).toEqual([]);
        },
    );
});

describe('a user with a grant', () => {
    it.each(WRITES)('passes the check for %s %s', async (method, path) => {
        vi.mocked(isProjectManager).mockResolvedValue(true);

        const res = await send(method, path);

        // The empty body, or the unknown project, stops it after the guard
        expect(res.status).not.toBe(403);
        expect(isProjectManager).toHaveBeenCalledWith(db, USER_ID, PROJECT_ID);
        expect(audits().every((entry) => entry.result !== 'denied')).toBe(true);
    });
});

describe.each(['sudoer', 'root'] as const)('a %s', (kind) => {
    it.each(WRITES)(
        'passes the check for %s %s without a lookup',
        async (method, path) => {
            role = kind;

            const res = await send(method, path);

            expect(res.status).not.toBe(403);
            expect(isProjectManager).not.toHaveBeenCalled();
            expect(releaseProjectId).not.toHaveBeenCalled();
            expect(projectIdBySlug).not.toHaveBeenCalled();
        },
    );
});

describe('reads', () => {
    it('stay open to a user without a grant', async () => {
        vi.mocked(isProjectManager).mockResolvedValue(false);
        vi.mocked(getProject).mockResolvedValue(null);

        const res = await send('GET', `${L}`, undefined);

        expect(res.status).toBe(404);
        expect(isProjectManager).not.toHaveBeenCalled();
    });
});

describe('canManage', () => {
    const projects = [
        project(),
        project({ id: OTHER_PROJECT_ID, slug: 'other' }),
    ];

    it('is true only for the projects a user manages', async () => {
        vi.mocked(listProjects).mockResolvedValue(projects);
        vi.mocked(managedProjectIds).mockResolvedValue([PROJECT_ID]);

        const res = await send('GET', '/projects', undefined);

        expect(res.status).toBe(200);
        const body = (await res.json()) as { id: string; canManage: boolean }[];
        expect(body.map((p) => [p.id, p.canManage])).toEqual([
            [PROJECT_ID, true],
            [OTHER_PROJECT_ID, false],
        ]);
        expect(managedProjectIds).toHaveBeenCalledOnce();
        expect(managedProjectIds).toHaveBeenCalledWith(db, USER_ID);
    });

    it('is true for every project for a sudoer, without a query', async () => {
        role = 'sudoer';
        vi.mocked(listProjects).mockResolvedValue(projects);

        const res = await send('GET', '/projects', undefined);

        const body = (await res.json()) as { canManage: boolean }[];
        expect(body.map((p) => p.canManage)).toEqual([true, true]);
        expect(managedProjectIds).not.toHaveBeenCalled();
    });

    it('is on the answer to a project create and edit', async () => {
        role = 'sudoer';
        vi.mocked(createProject).mockResolvedValue(PROJECT_ID);
        vi.mocked(getProject).mockResolvedValue(project());
        vi.mocked(lockProject).mockResolvedValue({
            project: {
                ...project(),
                branches: [
                    {
                        key: 'release',
                        prefix: 'R',
                        description: '',
                        latest: null,
                        drafts: 0,
                        scheduled: 0,
                    },
                ],
            },
            current: true,
        });
        vi.mocked(consumeDanger).mockResolvedValue(true);

        const input = {
            slug: SLUG,
            name: 'SACR',
            cdnPrefix: 'blender/sakura-character-rig/',
            multiBuild: true,
            versionFolders: true,
            targetSoftware: 'Blender',
            repositoryUrl: null,
            gitTagFormat: 'v{version}',
            fileNameTemplate: null,
            changelogPresets: ['Added'],
            branches: [{ key: 'release', prefix: 'R', description: '' }],
        };

        const created = await send('POST', '/projects', input);
        expect(created.status).toBe(201);
        expect(await created.json()).toMatchObject({ canManage: true });

        const edited = await send('PATCH', `/projects/${SLUG}`, {
            ...input,
            updatedAt: '2026-12-12T10:00:00.123456+00:00',
        });
        expect(edited.status).toBe(200);
        expect(await edited.json()).toMatchObject({ canManage: true });
    });
});
