// Specs for /v2/admin/releases/projects/{slug}/managers.
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../../lib/client.ts';
import {
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../../lib/sql.ts';
import { newSessionToken } from '../../lib/tokens.ts';
import type { ReleaseProjectManager } from '../types.ts';
import {
    addManager,
    findManagerCandidate,
    getManager,
    isProjectManager,
    listManagers,
    projectIdBySlug,
    removeManager,
    type ManagerCandidate,
} from './sql.ts';

vi.mock('../../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./sql.ts');

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = {} as Env;
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const MEMBER_ID = '77777777-7777-4777-8777-777777777777';
const SLUG = 'sakura-character-rig';
const PATH = `/projects/${SLUG}/managers`;

let token: string;
let role: SessionRow['role'];
let elevated: boolean;

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    role = 'sudoer';
    elevated = true;
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    vi.mocked(getSession).mockImplementation(async () => session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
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
        elevated_until: elevated ? new Date(Date.now() + 5 * 60_000) : null,
        elevated,
    };
}

function send(method: string, path: string) {
    return createApp().request(
        `/v2/admin/releases${path}`,
        {
            method,
            headers: {
                Origin: ORIGIN,
                Cookie: `${COOKIE}=${token}`,
            },
        },
        env,
    );
}

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}

const MANAGER: ReleaseProjectManager = {
    username: 'mika',
    displayName: 'Mika',
    role: 'user',
    grantedAt: '2026-12-13T10:00:00.000000+00:00',
    grantedBy: 'sakura',
};

function candidate(overrides: Partial<ManagerCandidate> = {}) {
    return {
        id: MEMBER_ID,
        username: 'mika',
        role: 'user',
        disabled: false,
        ...overrides,
    } satisfies ManagerCandidate;
}

describe('GET /projects/{slug}/managers', () => {
    it('lists the managers for a sudoer without a query on the grant', async () => {
        vi.mocked(listManagers).mockResolvedValue([MANAGER]);

        const res = await send('GET', PATH);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([MANAGER]);
        expect(listManagers).toHaveBeenCalledWith(db, PROJECT_ID);
        expect(isProjectManager).not.toHaveBeenCalled();
    });

    it('lists them for a user who manages the project', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(true);
        vi.mocked(listManagers).mockResolvedValue([MANAGER]);

        const res = await send('GET', PATH);

        expect(res.status).toBe(200);
        expect(isProjectManager).toHaveBeenCalledWith(db, USER_ID, PROJECT_ID);
    });

    it('answers 403 to a user who does not, listing nothing', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send('GET', PATH);

        expect(res.status).toBe(403);
        expect(listManagers).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown project', async () => {
        vi.mocked(projectIdBySlug).mockResolvedValue(null);

        const res = await send('GET', PATH);

        expect(res.status).toBe(404);
    });
});

describe.each([
    ['PUT', 'release_project.manager_add'],
    ['DELETE', 'release_project.manager_remove'],
])('%s /projects/{slug}/managers/{username}', (method, action) => {
    it('answers 403 to a user who does not manage the project, and audits it denied', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send(method, `${PATH}/mika`);

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden' });
        expect(addManager).not.toHaveBeenCalled();
        expect(removeManager).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action,
                result: 'denied',
                details: { reason: 'forbidden', project: SLUG },
            },
        ]);
    });

    it('lets a user who manages the project through', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(true);
        vi.mocked(findManagerCandidate).mockResolvedValue(candidate());
        vi.mocked(addManager).mockResolvedValue(true);
        vi.mocked(removeManager).mockResolvedValue(true);
        vi.mocked(getManager).mockResolvedValue(MANAGER);
        vi.mocked(listManagers).mockResolvedValue([]);

        const res = await send(method, `${PATH}/mika`);

        expect(res.status).toBe(method === 'PUT' ? 201 : 200);
        expect(isProjectManager).toHaveBeenCalledWith(db, USER_ID, PROJECT_ID);
    });

    it('needs a passkey step-up, even from a sudoer', async () => {
        elevated = false;

        const res = await send(method, `${PATH}/mika`);

        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({
            error: 'Elevation required',
        });
        expect(addManager).not.toHaveBeenCalled();
        expect(removeManager).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown project', async () => {
        vi.mocked(projectIdBySlug).mockResolvedValue(null);

        const res = await send(method, `${PATH}/mika`);

        expect(res.status).toBe(404);
        expect(audits()).toEqual([]);
    });

    it('records the manager as the subject, and the session', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(candidate());
        vi.mocked(addManager).mockResolvedValue(true);
        vi.mocked(removeManager).mockResolvedValue(true);
        vi.mocked(getManager).mockResolvedValue(MANAGER);
        vi.mocked(listManagers).mockResolvedValue([]);

        await send(method, `${PATH}/mika`);

        expect(audits()).toMatchObject([
            {
                action,
                result: 'success',
                subjectUserId: MEMBER_ID,
                sessionId: publicId(token),
            },
        ]);
    });

    it('refuses the caller changing their own access with 409', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(
            candidate({ id: USER_ID, username: 'sakura', role: 'sudoer' }),
        );

        const res = await send(method, `${PATH}/sakura`);

        expect(res.status).toBe(409);
        expect(addManager).not.toHaveBeenCalled();
        expect(removeManager).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { action, result: 'failure', details: { reason: 'self_change' } },
        ]);
        expect(audits()[0]!.subjectUserId).toBeUndefined();
    });
});

describe('PUT /projects/{slug}/managers/{username}', () => {
    it('adds a manager, answers 201 and audits it', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(candidate());
        vi.mocked(addManager).mockResolvedValue(true);
        vi.mocked(getManager).mockResolvedValue(MANAGER);

        const res = await send('PUT', `${PATH}/Mika`);

        expect(res.status).toBe(201);
        expect(await res.json()).toEqual(MANAGER);
        expect(findManagerCandidate).toHaveBeenCalledWith(db, 'Mika');
        expect(addManager).toHaveBeenCalledWith(
            db,
            PROJECT_ID,
            MEMBER_ID,
            USER_ID,
        );
        expect(audits()).toMatchObject([
            {
                action: 'release_project.manager_add',
                result: 'success',
                details: {
                    project: SLUG,
                    username: 'Mika',
                    userId: MEMBER_ID,
                    created: true,
                },
            },
        ]);
    });

    it('answers 200 with the existing grant for one that exists', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(candidate());
        vi.mocked(addManager).mockResolvedValue(false);
        vi.mocked(getManager).mockResolvedValue(MANAGER);

        const res = await send('PUT', `${PATH}/mika`);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(MANAGER);
        expect(audits()).toMatchObject([
            { result: 'success', details: { created: false } },
        ]);
    });

    it('answers 404 for an unknown user', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(null);

        const res = await send('PUT', `${PATH}/nobody`);

        expect(res.status).toBe(404);
        expect(addManager).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'release_project.manager_add',
                result: 'failure',
                details: { reason: 'unknown_user' },
            },
        ]);
    });

    it('answers 404 for a disabled user', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(
            candidate({ disabled: true }),
        );

        const res = await send('PUT', `${PATH}/mika`);

        expect(res.status).toBe(404);
        expect(addManager).not.toHaveBeenCalled();
    });

    it.each(['sudoer', 'root'] as const)(
        'answers 400 for a %s, who already manages every project',
        async (target) => {
            vi.mocked(findManagerCandidate).mockResolvedValue(
                candidate({ role: target }),
            );

            const res = await send('PUT', `${PATH}/mika`);

            expect(res.status).toBe(400);
            expect(addManager).not.toHaveBeenCalled();
            expect(audits()).toMatchObject([
                {
                    result: 'failure',
                    details: { reason: 'already_manages' },
                },
            ]);
        },
    );
});

describe('DELETE /projects/{slug}/managers/{username}', () => {
    it('removes a manager, answers the rest and audits it', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(candidate());
        vi.mocked(removeManager).mockResolvedValue(true);
        vi.mocked(listManagers).mockResolvedValue([]);

        const res = await send('DELETE', `${PATH}/mika`);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([]);
        expect(removeManager).toHaveBeenCalledWith(db, PROJECT_ID, MEMBER_ID);
        expect(audits()).toMatchObject([
            {
                action: 'release_project.manager_remove',
                result: 'success',
                details: { project: SLUG, username: 'mika', userId: MEMBER_ID },
            },
        ]);
    });

    it('answers 404 for a user who is not a manager', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(candidate());
        vi.mocked(removeManager).mockResolvedValue(false);

        const res = await send('DELETE', `${PATH}/mika`);

        expect(res.status).toBe(404);
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'not_manager' } },
        ]);
    });

    it('answers 404 for an unknown user', async () => {
        vi.mocked(findManagerCandidate).mockResolvedValue(null);

        const res = await send('DELETE', `${PATH}/nobody`);

        expect(res.status).toBe(404);
        expect(removeManager).not.toHaveBeenCalled();
    });
});

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
