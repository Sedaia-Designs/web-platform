// Specs for the shared setup of the /v2/admin/storage routes: request validation,
// access checks, audit entries and the lookups of other users and rows. The R2 work
// behind each route isn't written yet and answers 501, so those routes are mounted here with
// STORAGE_DRAFT_ROUTES on; mounts.test.ts covers them switched off.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME, STORAGE_BUCKET } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    consumeDanger,
    getSession,
    revokeSession,
    touchSession,
    writeAudit,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import type { StorageGrant } from './access';
import {
    deleteGrant,
    getGrant,
    getStorageUser,
    getUpload,
    listGrants,
    listUserGrants,
    upsertGrant,
} from './sql';

vi.mock('~/v2/admin/constants.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/v2/admin/constants.ts')>()),
    STORAGE_DRAFT_ROUTES: true,
}));
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    revokeSession: vi.fn(),
    consumeDanger: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./sql', () => ({
    listUserGrants: vi.fn(),
    listGrants: vi.fn(),
    upsertGrant: vi.fn(),
    deleteGrant: vi.fn(),
    getGrant: vi.fn(),
    getStorageUser: vi.fn(),
    getUpload: vi.fn(),
}));

const db = { query: vi.fn() };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const UPLOAD_ID = '22222222-2222-4222-8222-222222222222';
const env = { ADMIN_AUTH_RATE_LIMIT: { limit: vi.fn() } } as unknown as Env;

let token: string;

const grant = (prefix: string, level: StorageGrant['level']): StorageGrant => ({
    bucket: STORAGE_BUCKET,
    prefix,
    level,
});

function session(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: USER_ID,
        username: 'alice',
        display_name: 'Alice',
        role: 'user',
        avatar_key: null,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date('2026-11-25T16:00:00Z'),
        idle_expires_at: new Date('2026-11-25T12:15:00Z'),
        elevated_until: null,
        elevated: false,
        ...overrides,
    };
}

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    db.query.mockResolvedValue({ rows: [], rowCount: 0 });
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(new Date('2026-11-25T12:30:00Z'));
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    vi.mocked(revokeSession).mockResolvedValue(undefined);
    vi.mocked(consumeDanger).mockResolvedValue(true);
    vi.mocked(listUserGrants).mockResolvedValue([
        grant('users/alice/', 'delete'),
        grant('shared/', 'read'),
    ]);
    ({ token } = await newSessionToken());
});

/** Calls a storage route through the whole app, as the admin panel would. */
function send(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        Cookie: `${COOKIE}=${token}`,
        'User-Agent': 'vitest',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return createApp().request(
        `/v2/admin/storage${path}`,
        {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        },
        env,
    );
}

/** The audit entries written, as `[action, result, details]`. */
function audits() {
    return vi
        .mocked(writeAudit)
        .mock.calls.map(([, entry]) => [
            entry.action,
            entry.result,
            entry.details,
        ]);
}

describe('GET /roots', () => {
    it("answers the caller's grants, sorted, without auditing", async () => {
        const res = await send('GET', '/roots');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            roots: [grant('shared/', 'read'), grant('users/alice/', 'delete')],
        });
        expect(listUserGrants).toHaveBeenCalledWith(db, USER_ID);
        expect(writeAudit).not.toHaveBeenCalled();
    });

    it('gives root the whole bucket', async () => {
        vi.mocked(getSession).mockResolvedValue(session({ role: 'root' }));
        const res = await send('GET', '/roots');
        expect(await res.json()).toEqual({ roots: [grant('', 'manage')] });
    });

    it('answers 401 without a session', async () => {
        vi.mocked(getSession).mockResolvedValue(null);
        expect((await send('GET', '/roots')).status).toBe(401);
    });
});

describe('GET /list', () => {
    it('leads through an ancestor folder without R2', async () => {
        const res = await send('GET', '/list?prefix=users/');
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
            prefix: 'users/',
            level: null,
            folders: ['users/alice/'],
            files: [],
        });
    });

    it("answers 404 and audits a refusal for someone else's folder", async () => {
        const res = await send('GET', '/list?prefix=users/bob/');
        expect(res.status).toBe(404);
        expect(audits()).toEqual([
            [
                'storage.list',
                'denied',
                expect.objectContaining({
                    reason: 'no_read_access',
                    prefix: 'users/bob/',
                }),
            ],
        ]);
    });

    it("doesn't treat users/al/ as inside users/alice/", async () => {
        expect((await send('GET', '/list?prefix=users/al/')).status).toBe(404);
    });

    it('answers 400 without auditing for a malformed folder', async () => {
        const res = await send('GET', '/list?prefix=users/../');
        expect(res.status).toBe(400);
        expect(writeAudit).not.toHaveBeenCalled();
    });

    it('reaches the R2 listing for a granted folder', async () => {
        expect((await send('GET', '/list?prefix=users/alice/')).status).toBe(
            501,
        );
    });
});

describe('POST /uploads', () => {
    const upload = {
        key: 'users/alice/a.png',
        size: 10,
        contentType: 'image/png',
    };

    it('answers 403 when the folder is only readable', async () => {
        const res = await send('POST', '/uploads', {
            ...upload,
            key: 'shared/a.png',
        });
        expect(res.status).toBe(403);
        expect(audits()[0]?.slice(0, 2)).toEqual(['storage.upload', 'denied']);
    });

    it('needs a confirmation to overwrite, used only after access passes', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await send('POST', '/uploads', {
            ...upload,
            overwrite: true,
        });
        expect(res.status).toBe(403);
        expect(audits()[0]?.slice(0, 2)).toEqual([
            'storage.overwrite',
            'denied',
        ]);

        vi.mocked(consumeDanger).mockClear();
        await send('POST', '/uploads', {
            ...upload,
            key: 'users/bob/a.png',
            overwrite: true,
        });
        expect(consumeDanger).not.toHaveBeenCalled();
    });

    it('audits a malformed body as a failure', async () => {
        const res = await send('POST', '/uploads', { ...upload, size: -1 });
        expect(res.status).toBe(400);
        expect(audits()[0]?.slice(0, 2)).toEqual(['storage.upload', 'failure']);
    });
});

describe('POST /uploads/{id}/finish', () => {
    it("loads only the caller's own upload, and 404s otherwise", async () => {
        vi.mocked(getUpload).mockResolvedValue(null);
        const res = await send('POST', `/uploads/${UPLOAD_ID}/finish`);
        expect(res.status).toBe(404);
        expect(getUpload).toHaveBeenCalledWith(db, UPLOAD_ID, USER_ID);
        expect(audits()[0]?.slice(0, 2)).toEqual(['storage.upload', 'denied']);
    });

    it('records an overwrite under storage.overwrite', async () => {
        vi.mocked(getUpload).mockResolvedValue({
            id: UPLOAD_ID,
            bucket: STORAGE_BUCKET,
            key: 'shared/a.png',
            expected_size: '10',
            content_type: 'image/png',
            overwrite: true,
            expired: false,
        });
        const res = await send('POST', `/uploads/${UPLOAD_ID}/finish`);
        expect(res.status).toBe(403);
        expect(audits()[0]?.slice(0, 2)).toEqual([
            'storage.overwrite',
            'denied',
        ]);
    });
});

describe('POST /move', () => {
    it('checks the destination too', async () => {
        const res = await send('POST', '/move', {
            from: 'users/alice/a.png',
            to: 'shared/a.png',
        });
        expect(res.status).toBe(403);
        expect(audits()[0]?.[2]).toMatchObject({ end: 'to' });
    });
});

describe('grants', () => {
    const GRANT_ID = '33333333-3333-4333-8333-333333333333';
    const BOB = {
        id: 'bob-id',
        username: 'bob',
        display_name: 'Bob',
        role: 'user' as const,
        disabled: false,
    };
    const GRANTED_AT = new Date('2026-11-25T12:00:00Z');

    /** Alice, elevated, managing users/alice/. */
    function asManager() {
        vi.mocked(getSession).mockResolvedValue(session({ elevated: true }));
        vi.mocked(listUserGrants).mockResolvedValue([
            grant('users/alice/', 'manage'),
        ]);
    }

    /** The statements sent through the client, such as BEGIN and COMMIT. */
    const statements = () => vi.mocked(db.query).mock.calls.map(([sql]) => sql);

    describe('GET /grants', () => {
        it('lists the grants on a managed folder and below', async () => {
            asManager();
            vi.mocked(listGrants).mockResolvedValue([
                {
                    id: GRANT_ID,
                    bucket: STORAGE_BUCKET,
                    prefix: 'users/alice/shared/',
                    level: 'read',
                    user_id: 'bob-id',
                    username: 'bob',
                    display_name: 'Bob',
                    granted_by_username: null,
                    granted_at: GRANTED_AT,
                },
            ]);
            const res = await send('GET', '/grants?prefix=users/alice/');
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({
                bucket: STORAGE_BUCKET,
                prefix: 'users/alice/',
                grants: [
                    {
                        id: GRANT_ID,
                        bucket: STORAGE_BUCKET,
                        prefix: 'users/alice/shared/',
                        level: 'read',
                        grantee: { username: 'bob', displayName: 'Bob' },
                        grantedBy: null,
                        grantedAt: GRANTED_AT.toISOString(),
                    },
                ],
            });
            expect(listGrants).toHaveBeenCalledWith(
                db,
                STORAGE_BUCKET,
                'users/alice/',
            );
            expect(writeAudit).not.toHaveBeenCalled();
        });

        it('answers 403 to a folder held below manage, without listing', async () => {
            const res = await send('GET', '/grants?prefix=users/alice/');
            expect(res.status).toBe(403);
            expect(listGrants).not.toHaveBeenCalled();
        });
    });

    describe('PUT /grants', () => {
        const body = { prefix: 'users/alice/', username: 'bob', level: 'read' };

        it('needs a passkey step-up first', async () => {
            expect((await send('PUT', '/grants', body)).status).toBe(403);
            expect(getStorageUser).not.toHaveBeenCalled();
        });

        it('needs manage on the folder', async () => {
            vi.mocked(getSession).mockResolvedValue(
                session({ elevated: true }),
            );
            const res = await send('PUT', '/grants', body);
            expect(res.status).toBe(403);
            expect(audits()[0]?.slice(0, 2)).toEqual([
                'storage.grant',
                'denied',
            ]);
        });

        it('refuses a folder name the database would refuse', async () => {
            asManager();
            const res = await send('PUT', '/grants', {
                ...body,
                prefix: 'users/alice/my folder/',
            });
            expect(res.status).toBe(400);
            expect(audits()[0]?.slice(0, 2)).toEqual([
                'storage.grant',
                'failure',
            ]);
        });

        it.each([
            ['an unknown grantee', null, 404, 'unknown_grantee'],
            [
                'a disabled grantee',
                { ...BOB, disabled: true },
                404,
                'grantee_disabled',
            ],
            ['root', { ...BOB, role: 'root' as const }, 400, 'grantee_is_root'],
            ['the caller', { ...BOB, id: USER_ID }, 403, 'grantee_is_self'],
        ])('refuses %s', async (_, grantee, status, reason) => {
            asManager();
            vi.mocked(getStorageUser).mockResolvedValue(grantee);
            const res = await send('PUT', '/grants', body);
            expect(res.status).toBe(status);
            expect(getStorageUser).toHaveBeenCalledWith(db, 'bob');
            expect(audits()[0]?.[2]).toMatchObject({ reason });
            expect(upsertGrant).not.toHaveBeenCalled();
        });

        it('creates a grant with 201, auditing inside the transaction', async () => {
            asManager();
            vi.mocked(getStorageUser).mockResolvedValue(BOB);
            vi.mocked(upsertGrant).mockResolvedValue({
                id: GRANT_ID,
                granted_at: GRANTED_AT,
                previous_level: null,
            });
            const res = await send('PUT', '/grants', body);
            expect(res.status).toBe(201);
            expect(await res.json()).toEqual({
                id: GRANT_ID,
                bucket: STORAGE_BUCKET,
                prefix: 'users/alice/',
                level: 'read',
                grantee: { username: 'bob', displayName: 'Bob' },
                grantedBy: 'alice',
                grantedAt: GRANTED_AT.toISOString(),
            });
            expect(upsertGrant).toHaveBeenCalledWith(db, {
                bucket: STORAGE_BUCKET,
                prefix: 'users/alice/',
                level: 'read',
                userId: 'bob-id',
                grantedBy: USER_ID,
            });
            expect(audits()).toEqual([
                [
                    'storage.grant',
                    'success',
                    expect.objectContaining({
                        grantId: GRANT_ID,
                        granteeId: 'bob-id',
                        previousLevel: null,
                    }),
                ],
            ]);
            expect(statements()).toEqual(['BEGIN', 'COMMIT']);
        });

        it('records the grantee as the subject, and the session', async () => {
            asManager();
            vi.mocked(getStorageUser).mockResolvedValue(BOB);
            vi.mocked(upsertGrant).mockResolvedValue({
                id: GRANT_ID,
                granted_at: GRANTED_AT,
                previous_level: null,
            });
            await send('PUT', '/grants', body);
            expect(vi.mocked(writeAudit).mock.calls[0]![1]).toMatchObject({
                subjectUserId: 'bob-id',
                sessionId: publicId(token),
            });
        });

        it('records no subject for a grant to oneself', async () => {
            asManager();
            vi.mocked(getStorageUser).mockResolvedValue({
                ...BOB,
                id: USER_ID,
            });
            await send('PUT', '/grants', body);
            expect(
                vi.mocked(writeAudit).mock.calls[0]![1].subjectUserId,
            ).toBeUndefined();
        });

        it('answers 200 when it replaces a level', async () => {
            asManager();
            vi.mocked(getStorageUser).mockResolvedValue(BOB);
            vi.mocked(upsertGrant).mockResolvedValue({
                id: GRANT_ID,
                granted_at: GRANTED_AT,
                previous_level: 'write',
            });
            const res = await send('PUT', '/grants', body);
            expect(res.status).toBe(200);
            expect(audits()[0]?.[2]).toMatchObject({ previousLevel: 'write' });
        });

        it('rolls back when the audit entry fails', async () => {
            asManager();
            vi.mocked(getStorageUser).mockResolvedValue(BOB);
            vi.mocked(upsertGrant).mockResolvedValue({
                id: GRANT_ID,
                granted_at: GRANTED_AT,
                previous_level: null,
            });
            vi.mocked(writeAudit).mockRejectedValue(new Error('audit down'));
            const res = await send('PUT', '/grants', body);
            expect(res.status).toBe(500);
            expect(statements()).toEqual(['BEGIN', 'ROLLBACK']);
        });
    });

    describe('DELETE /grants/{id}', () => {
        const bobsGrant = (prefix: string, userId = 'bob-id') => ({
            id: GRANT_ID,
            bucket: STORAGE_BUCKET,
            prefix,
            level: 'read' as const,
            user_id: userId,
            username: 'bob',
        });

        it("404s a grant on a folder the caller can't read", async () => {
            asManager();
            vi.mocked(getGrant).mockResolvedValue(bobsGrant('users/bob/'));
            const res = await send('DELETE', `/grants/${GRANT_ID}`);
            expect(res.status).toBe(404);
            expect(audits()[0]?.slice(0, 2)).toEqual([
                'storage.revoke',
                'denied',
            ]);
            expect(deleteGrant).not.toHaveBeenCalled();
        });

        it('404s an unknown or malformed id', async () => {
            asManager();
            vi.mocked(getGrant).mockResolvedValue(null);
            expect((await send('DELETE', `/grants/${GRANT_ID}`)).status).toBe(
                404,
            );
            expect((await send('DELETE', '/grants/not-a-uuid')).status).toBe(
                404,
            );
        });

        it("refuses the caller's own grant", async () => {
            asManager();
            vi.mocked(getGrant).mockResolvedValue(
                bobsGrant('users/alice/', USER_ID),
            );
            const res = await send('DELETE', `/grants/${GRANT_ID}`);
            expect(res.status).toBe(403);
            expect(audits()[0]?.[2]).toMatchObject({
                reason: 'grantee_is_self',
            });
        });

        it("records the grant's holder as the subject, and the session", async () => {
            asManager();
            vi.mocked(getGrant).mockResolvedValue(bobsGrant('users/alice/x/'));
            vi.mocked(deleteGrant).mockResolvedValue(true);
            await send('DELETE', `/grants/${GRANT_ID}`);
            expect(vi.mocked(writeAudit).mock.calls[0]![1]).toMatchObject({
                subjectUserId: 'bob-id',
                sessionId: publicId(token),
            });
        });

        it('revokes with 204, auditing inside the transaction', async () => {
            asManager();
            vi.mocked(getGrant).mockResolvedValue(bobsGrant('users/alice/x/'));
            vi.mocked(deleteGrant).mockResolvedValue(true);
            const res = await send('DELETE', `/grants/${GRANT_ID}`);
            expect(res.status).toBe(204);
            expect(deleteGrant).toHaveBeenCalledWith(db, GRANT_ID);
            expect(audits()).toEqual([
                [
                    'storage.revoke',
                    'success',
                    expect.objectContaining({
                        grantId: GRANT_ID,
                        prefix: 'users/alice/x/',
                    }),
                ],
            ]);
            expect(statements()).toEqual(['BEGIN', 'COMMIT']);
        });

        it('404s when someone else revoked it first', async () => {
            asManager();
            vi.mocked(getGrant).mockResolvedValue(bobsGrant('users/alice/x/'));
            vi.mocked(deleteGrant).mockResolvedValue(false);
            const res = await send('DELETE', `/grants/${GRANT_ID}`);
            expect(res.status).toBe(404);
            expect(audits()).toEqual([
                [
                    'storage.revoke',
                    'denied',
                    expect.objectContaining({ reason: 'unknown_grant' }),
                ],
            ]);
        });
    });
});

describe('GET /usage', () => {
    it("refuses a plain user someone else's usage", async () => {
        const res = await send('GET', '/usage?username=bob');
        expect(res.status).toBe(404);
        expect(getStorageUser).not.toHaveBeenCalled();
    });

    it("lets a sudoer look up another user's usage", async () => {
        vi.mocked(getSession).mockResolvedValue(session({ role: 'sudoer' }));
        vi.mocked(getStorageUser).mockResolvedValue(null);
        expect((await send('GET', '/usage?username=bob')).status).toBe(404);
        expect(getStorageUser).toHaveBeenCalledWith(db, 'bob');
    });
});

describe('GET /analytics', () => {
    it('is for root only', async () => {
        expect((await send('GET', '/analytics')).status).toBe(404);
        vi.mocked(getSession).mockResolvedValue(session({ role: 'root' }));
        expect((await send('GET', '/analytics')).status).toBe(501);
    });
});

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
