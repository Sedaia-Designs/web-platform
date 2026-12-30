// Specs for GET /v2/admin/session and
// POST /v2/admin/session/keepalive.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import {
    IDLE_TIMEOUT_MINUTES,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    getSession,
    revokeSession,
    touchSession,
    writeAudit,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';

// Keep requestMeta, which lives in the same module
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    revokeSession: vi.fn(),
    writeAudit: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const IP = '203.0.113.7';
const IDLE_EXPIRES_AT = new Date('2026-11-23T12:15:00.000Z');
const TOUCHED_UNTIL = new Date('2026-11-23T12:30:00.000Z');
const ABSOLUTE_EXPIRES_AT = new Date('2026-11-23T16:00:00.000Z');

const limit = vi.fn();
const env = {
    ADMIN_AUTH_RATE_LIMIT: { limit },
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
} as unknown as Env;

let token: string;
let hash: Uint8Array;

beforeEach(async () => {
    // Reset, not just clear, so one test's mocked row can't leak into the next.
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    limit.mockResolvedValue({ success: true });
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(TOUCHED_UNTIL);
    vi.mocked(revokeSession).mockResolvedValue(undefined);
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    ({ token, hash } = await newSessionToken());
});

/** A live stage 2 session. */
function session(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        role: 'sudoer',
        avatar_key: null,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: ABSOLUTE_EXPIRES_AT,
        idle_expires_at: IDLE_EXPIRES_AT,
        elevated_until: null,
        elevated: false,
        ...overrides,
    };
}

/** Calls a route through the whole app, as the admin panel would. */
function send(
    method: 'GET' | 'POST',
    path: string,
    { cookie = token }: { cookie?: string | null } = {},
) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
    };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        `/v2/admin/session${path}`,
        { method, headers },
        env,
    );
}

/** True when the response deletes the session cookie. */
function clearsCookie(res: Response): boolean {
    const header = res.headers.get('Set-Cookie') ?? '';
    return header.startsWith(`${COOKIE}=;`) && /Max-Age=0/i.test(header);
}

/** Specs both routes share: they sit behind requireSession(). */
function describeSessionGuard(
    call: (cookie?: string | null) => Response | Promise<Response>,
) {
    it('answers 401 without a session cookie, before touching the database', async () => {
        const res = await call(null);
        expect(res.status).toBe(401);
        expect(getSession).not.toHaveBeenCalled();
    });

    it('looks the session up by the hash of the cookie token', async () => {
        await call();
        expect(getSession).toHaveBeenCalledWith(db, hash, IDLE_TIMEOUT_MINUTES);
    });

    it('answers 401 to a stage 1 session, keeping it and its cookie', async () => {
        vi.mocked(getSession).mockResolvedValue(
            session({ stage: 'password_verified' }),
        );
        const res = await call();
        expect(res.status).toBe(401);
        expect(revokeSession).not.toHaveBeenCalled();
        expect(clearsCookie(res)).toBe(false);
    });

    it.each([
        ['no row has that hash', null],
        ['the session is revoked', session({ revoked: true })],
        ['the session is expired', session({ expired: true })],
        ['the session is idle', session({ idle: true })],
        ['the user is disabled', session({ disabled: true })],
    ])(
        'answers 401, revokes it and deletes the cookie when %s',
        async (_, row) => {
            vi.mocked(getSession).mockResolvedValue(row);
            const res = await call();
            expect(res.status).toBe(401);
            expect(revokeSession).toHaveBeenCalledWith(db, hash);
            expect(clearsCookie(res)).toBe(true);
        },
    );

    it('allows the admin app origin with credentials', async () => {
        const res = await call();
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
        expect(res.headers.get('Access-Control-Allow-Credentials')).toBe(
            'true',
        );
    });
}

describe('GET /session', () => {
    const get = (cookie?: string | null) => send('GET', '', { cookie });

    describeSessionGuard(get);

    it("answers the session's user and expiry times", async () => {
        const res = await get();
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            username: 'sakura',
            displayName: 'Sakura',
            role: 'sudoer',
            avatarUrl: null,
            idleExpiresAt: IDLE_EXPIRES_AT.toISOString(),
            absoluteExpiresAt: ABSOLUTE_EXPIRES_AT.toISOString(),
            elevatedUntil: null,
        });
    });

    it("answers the avatar's URL, for the ribbon", async () => {
        const key = `avatars/${USER_ID}/0123456789abcdef0123456789abcdef.webp`;
        vi.mocked(getSession).mockResolvedValue(session({ avatar_key: key }));
        const res = await get();
        expect(await res.json()).toMatchObject({
            avatarUrl: `https://assets.sedaia-designs.org/${key}`,
        });
    });

    it('answers when the elevation ends, for an elevated session', async () => {
        const elevatedUntil = new Date('2026-11-23T12:05:00.000Z');
        vi.mocked(getSession).mockResolvedValue(
            session({ elevated_until: elevatedUntil, elevated: true }),
        );
        const res = await get();
        expect(await res.json()).toMatchObject({
            elevatedUntil: elevatedUntil.toISOString(),
        });
    });

    it.each(['root', 'sudoer', 'user'] as const)(
        'answers for a %s',
        async (role) => {
            vi.mocked(getSession).mockResolvedValue(session({ role }));
            const res = await get();
            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({ role });
        },
    );

    it('does not count as activity, so polling cannot keep a session alive', async () => {
        await get();
        expect(touchSession).not.toHaveBeenCalled();
    });

    it('is not rate limited', async () => {
        limit.mockResolvedValue({ success: false });
        const res = await get();
        expect(res.status).toBe(200);
        expect(limit).not.toHaveBeenCalled();
    });

    it('writes no audit entry', async () => {
        await get();
        expect(writeAudit).not.toHaveBeenCalled();
    });
});

describe('POST /session/keepalive', () => {
    const keepalive = (cookie?: string | null) =>
        send('POST', '/keepalive', { cookie });

    describeSessionGuard(keepalive);

    it('answers the new idle expiry', async () => {
        const res = await keepalive();
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            idleExpiresAt: TOUCHED_UNTIL.toISOString(),
        });
    });

    it('resets the idle timer of the cookie session once', async () => {
        await keepalive();
        expect(touchSession).toHaveBeenCalledTimes(1);
        expect(touchSession).toHaveBeenCalledWith(
            db,
            hash,
            IDLE_TIMEOUT_MINUTES,
        );
    });

    it('logs session.keepalive as a success under the session user', async () => {
        await keepalive();
        expect(writeAudit).toHaveBeenCalledTimes(1);
        expect(vi.mocked(writeAudit).mock.calls[0]![1]).toMatchObject({
            userId: USER_ID,
            username: 'sakura',
            action: 'session.keepalive',
            result: 'success',
            ip: IP,
            userAgent: 'vitest',
        });
    });

    it('records the public id of the session that acted, and no subject', async () => {
        await keepalive();
        const [, entry] = vi.mocked(writeAudit).mock.calls[0]!;
        expect(entry.sessionId).toBe(publicId(token));
        expect(entry.subjectUserId).toBeUndefined();
    });

    it('answers 401 when the session is revoked while its activity is recorded', async () => {
        vi.mocked(touchSession).mockResolvedValue(null);
        const res = await keepalive();
        expect(res.status).toBe(401);
        expect(writeAudit).not.toHaveBeenCalled();
    });

    it('answers 429 before opening the database once the IP is over the limit', async () => {
        limit.mockResolvedValue({ success: false });
        const res = await keepalive();
        expect(useAdminDatabase).not.toHaveBeenCalled();
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('60');
        expect(await res.json()).toEqual({
            error: 'Too many attempts, try again later',
        });
    });

    it('counts the request against the client IP', async () => {
        await keepalive();
        expect(limit).toHaveBeenCalledWith({ key: `admin-auth:${IP}` });
    });

    it('cannot be reached with GET', async () => {
        const res = await send('GET', '/keepalive');
        expect(res.status).toBe(404);
    });
});

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
