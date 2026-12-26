// Specs for POST /v2/admin/auth/check, the password
// confirmation before a minor destructive action.
import { Buffer } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import {
    LOCKOUT_DURATION_MINUTES,
    MAX_FAILED_LOGIN_ATTEMPTS,
    MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES,
    PASSWORD_BODY_MAX_BYTES,
    PASSWORD_MAX_LENGTH,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import { verifyPassword } from '../lib/password.ts';
import {
    confirmDanger,
    getSession,
    getUser,
    recordFailedLogin,
    resetFailedLogins,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
    type UserLogin,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';

// Keep requestMeta, which lives in the same module
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/password.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/password.ts')>()),
    verifyPassword: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    revokeSession: vi.fn(),
    getUser: vi.fn(),
    recordFailedLogin: vi.fn(),
    resetFailedLogins: vi.fn(),
    confirmDanger: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const IP = '203.0.113.7';
const PASSWORD = 'correct horse battery';
const HASH = '$scrypt$real-hash';

/** A rate limit that always allows. */
const env = {
    ADMIN_AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
} as unknown as Env;

let token: string;
let hash: Uint8Array;

beforeEach(async () => {
    // Reset, not just clear, so one test's mocked row can't leak into the next.
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(getUser).mockResolvedValue(user());
    vi.mocked(verifyPassword).mockImplementation(
        async (password, stored) => password === PASSWORD && stored === HASH,
    );
    vi.mocked(recordFailedLogin).mockResolvedValue(null);
    vi.mocked(resetFailedLogins).mockResolvedValue(undefined);
    vi.mocked(confirmDanger).mockResolvedValue(true);
    vi.mocked(transaction).mockImplementation((async (
        _db: unknown,
        work: () => Promise<unknown>,
    ) => work()) as typeof transaction);
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    ({ token, hash } = await newSessionToken());
});

/** A live stage 2 session. */
function session(overrides: Partial<SessionRow> = {}): SessionRow {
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
        ...overrides,
    };
}

/** The session's user, in good standing. */
function user(overrides: Partial<UserLogin> = {}): UserLogin {
    return {
        id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        password_hash: HASH,
        role: 'user',
        password_reset_required: false,
        password_expired: false,
        disabled: false,
        locked: false,
        webauthn_user_handle: Buffer.alloc(64, 7),
        ...overrides,
    };
}

/** Calls the route through the whole app, as the admin panel would. */
function check({
    cookie = token,
    payload = JSON.stringify({ password: PASSWORD }),
}: { cookie?: string | null; payload?: string } = {}) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
        'Content-Type': 'application/json',
    };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        '/v2/admin/auth/check',
        { method: 'POST', headers, body: payload },
        env,
    );
}

/** The single audit entry the request wrote. */
function auditEntry(): AuditEntry {
    expect(writeAudit).toHaveBeenCalledTimes(1);
    return vi.mocked(writeAudit).mock.calls[0]![1];
}

describe('POST /auth/check', () => {
    describe('session', () => {
        it('answers 401 without a session cookie', async () => {
            const res = await check({ cookie: null });
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
        });

        it('answers 401 to a stage 1 session', async () => {
            vi.mocked(getSession).mockResolvedValue(
                session({ stage: 'password_verified' }),
            );
            const res = await check();
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
            expect(confirmDanger).not.toHaveBeenCalled();
        });

        it('answers 413 to a body over 4 KB', async () => {
            const res = await check({
                payload: JSON.stringify({
                    password: 'x'.repeat(PASSWORD_BODY_MAX_BYTES),
                }),
            });
            expect(res.status).toBe(413);
            expect(getUser).not.toHaveBeenCalled();
        });
    });

    describe('body', () => {
        it.each([
            ['body that is not JSON', 'not json'],
            ['body without a password', JSON.stringify({})],
            ['numeric password', JSON.stringify({ password: 42 })],
        ])(
            'answers 401 to a %s, without loading the user',
            async (_, payload) => {
                const res = await check({ payload });
                expect(res.status).toBe(401);
                expect(auditEntry()).toMatchObject({
                    result: 'failure',
                    details: { reason: 'malformed_request' },
                });
                expect(getUser).not.toHaveBeenCalled();
                expect(confirmDanger).not.toHaveBeenCalled();
            },
        );

        it('answers 401 to a password over the maximum length', async () => {
            const res = await check({
                payload: JSON.stringify({
                    password: 'x'.repeat(PASSWORD_MAX_LENGTH + 1),
                }),
            });
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                details: { reason: 'password_too_long' },
            });
            expect(getUser).not.toHaveBeenCalled();
        });
    });

    describe('user', () => {
        it("loads the session's own user", async () => {
            await check();
            expect(getUser).toHaveBeenCalledWith(db, 'sakura');
        });

        it('answers 401 when the user is gone', async () => {
            vi.mocked(getUser).mockResolvedValue(null);
            const res = await check();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                details: { reason: 'unknown_user' },
            });
            expect(confirmDanger).not.toHaveBeenCalled();
        });

        it('answers 401 to a locked account without checking the password', async () => {
            vi.mocked(getUser).mockResolvedValue(user({ locked: true }));
            const res = await check();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'locked' },
            });
            expect(verifyPassword).not.toHaveBeenCalledWith(PASSWORD, HASH);
            expect(confirmDanger).not.toHaveBeenCalled();
        });

        it('answers 401 to a disabled account', async () => {
            vi.mocked(getUser).mockResolvedValue(user({ disabled: true }));
            const res = await check();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                details: { reason: 'disabled' },
            });
            expect(confirmDanger).not.toHaveBeenCalled();
        });
    });

    describe('password', () => {
        it('answers 401 to a wrong password and counts it toward the lockout', async () => {
            const res = await check({
                payload: JSON.stringify({ password: 'wrong' }),
            });
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                result: 'failure',
                details: { reason: 'wrong_password' },
            });
            expect(recordFailedLogin).toHaveBeenCalledWith(
                db,
                USER_ID,
                MAX_FAILED_LOGIN_ATTEMPTS,
                LOCKOUT_DURATION_MINUTES,
                MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES,
            );
            expect(confirmDanger).not.toHaveBeenCalled();
            expect(resetFailedLogins).not.toHaveBeenCalled();
        });

        it('answers 401 to a correct but expired password', async () => {
            vi.mocked(getUser).mockResolvedValue(
                user({ password_expired: true }),
            );
            const res = await check();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'password_expired' },
            });
            expect(confirmDanger).not.toHaveBeenCalled();
        });
    });

    describe('confirming', () => {
        it('answers 204 with no body', async () => {
            const res = await check();
            expect(res.status).toBe(204);
            expect(await res.text()).toBe('');
        });

        it('confirms the cookie session, resets the counter and logs auth.verify', async () => {
            await check();
            expect(confirmDanger).toHaveBeenCalledWith(db, hash);
            expect(resetFailedLogins).toHaveBeenCalledWith(db, USER_ID);
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                username: 'sakura',
                action: 'auth.verify',
                result: 'success',
                ip: IP,
            });
        });

        it('does all of it in one transaction', async () => {
            await check();
            expect(transaction).toHaveBeenCalledTimes(1);
        });

        it('answers 401 without resetting anything when the session ended first', async () => {
            vi.mocked(confirmDanger).mockResolvedValue(false);
            const res = await check();
            expect(res.status).toBe(401);
            expect(resetFailedLogins).not.toHaveBeenCalled();
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'session_invalid' },
            });
        });
    });
});
