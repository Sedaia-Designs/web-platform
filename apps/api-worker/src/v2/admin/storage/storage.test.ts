// Specs for the shared setup of the /v2/admin/storage routes: request validation,
// access checks, audit entries and the lookups of other users and rows. The R2 work
// behind each route isn't written yet and answers 501.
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
import { getGrant, getStorageUser, getUpload, listUserGrants } from './sql';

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
    getGrant: vi.fn(),
    getStorageUser: vi.fn(),
    getUpload: vi.fn(),
}));

const db = { fake: 'client' };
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

describe('PUT /grants', () => {
    const body = { prefix: 'users/alice/', username: 'bob', level: 'read' };

    it('needs a passkey step-up first', async () => {
        expect((await send('PUT', '/grants', body)).status).toBe(403);
        expect(getStorageUser).not.toHaveBeenCalled();
    });

    it('needs manage on the folder', async () => {
        vi.mocked(getSession).mockResolvedValue(session({ elevated: true }));
        const res = await send('PUT', '/grants', body);
        expect(res.status).toBe(403);
        expect(audits()[0]?.slice(0, 2)).toEqual(['storage.grant', 'denied']);
    });

    it('looks the grantee up and 404s an unknown one', async () => {
        vi.mocked(getSession).mockResolvedValue(
            session({ role: 'root', elevated: true }),
        );
        vi.mocked(getStorageUser).mockResolvedValue(null);
        const res = await send('PUT', '/grants', body);
        expect(res.status).toBe(404);
        expect(getStorageUser).toHaveBeenCalledWith(db, 'bob');
        expect(audits()[0]?.[2]).toMatchObject({ reason: 'unknown_grantee' });
    });
});

describe('DELETE /grants/{id}', () => {
    it("404s a grant on a folder the caller can't read", async () => {
        vi.mocked(getSession).mockResolvedValue(session({ elevated: true }));
        vi.mocked(getGrant).mockResolvedValue({
            id: UPLOAD_ID,
            bucket: STORAGE_BUCKET,
            prefix: 'users/bob/',
            level: 'read',
            user_id: 'bob-id',
            username: 'carol',
        });
        const res = await send('DELETE', `/grants/${UPLOAD_ID}`);
        expect(res.status).toBe(404);
        expect(audits()[0]?.slice(0, 2)).toEqual(['storage.revoke', 'denied']);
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
