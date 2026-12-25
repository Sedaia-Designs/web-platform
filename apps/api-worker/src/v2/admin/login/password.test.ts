// Specs for POST /v2/admin/login/password/reset.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '~/env';
import { errorHandler } from '~/lib/error-handler.ts';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import { hashPassword, verifyPassword } from '../lib/password.ts';
import {
    createSession,
    getSession,
    getUser,
    hasPasskey,
    replaceTemporaryPassword,
    resetFailedLogins,
    revokeOtherSessions,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
    type UserLogin,
} from '../lib/sql.ts';
import { hashToken, newSessionToken } from '../lib/tokens.ts';
import { password } from './password.ts';

// Keep requestMeta, which lives in the same module
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
// scrypt needs 64 MiB and ~200 ms per call; checkPassword stays real.
vi.mock('../lib/password.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/password.ts')>()),
    hashPassword: vi.fn(),
    verifyPassword: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    revokeSession: vi.fn(),
    getUser: vi.fn(),
    hasPasskey: vi.fn(),
    replaceTemporaryPassword: vi.fn(),
    revokeOtherSessions: vi.fn(),
    writeAudit: vi.fn(),
    recordFailedLogin: vi.fn(),
    createSession: vi.fn(),
    resetFailedLogins: vi.fn(),
    transaction: vi.fn(),
}));

const db = { fake: 'client' };
const send = vi.fn();
const env = { EMAIL: { send } } as unknown as Env;
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const USER_ID = '11111111-1111-1111-1111-111111111111';
const NEW_PASSWORD = 'a new passphrase';
const NEW_HASH = '$scrypt$new-hash';
const IP = '203.0.113.7';

let token: string;
let hash: Uint8Array;

beforeEach(async () => {
    // Reset, not just clear, so one test's mocked row can't leak into the next.
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(getUser).mockResolvedValue(user());
    vi.mocked(verifyPassword).mockResolvedValue(false);
    vi.mocked(hashPassword).mockResolvedValue(NEW_HASH);
    vi.mocked(replaceTemporaryPassword).mockResolvedValue(true);
    vi.mocked(revokeOtherSessions).mockResolvedValue(0);
    vi.mocked(hasPasskey).mockResolvedValue(false);
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    ({ token, hash } = await newSessionToken());
});

/** A live stage 1 session, as the password step leaves it. */
function session(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        role: 'user',
        avatar_key: null,
        revoked: false,
        stage: 'password_verified',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date(Date.now() + 5 * 60_000),
        idle_expires_at: new Date(Date.now() + 15 * 60_000),
        elevated_until: null,
        elevated: false,
        ...overrides,
    };
}

/** A user who signed in with a temporary password that hasn't expired. */
function user(overrides: Partial<UserLogin> = {}): UserLogin {
    return {
        id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        password_hash: '$scrypt$temporary-hash',
        role: 'user',
        password_reset_required: true,
        password_expired: false,
        disabled: false,
        locked: false,
        webauthn_user_handle: Buffer.alloc(64, 7),
        ...overrides,
    };
}

function app() {
    const app = new Hono<AppEnv>();
    app.onError(errorHandler);
    app.route('/', password);
    return app;
}

function reset(
    body: unknown = { newPassword: NEW_PASSWORD },
    { cookie = token, raw }: { cookie?: string | null; raw?: string } = {},
) {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
    };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return app().request(
        '/reset',
        { method: 'POST', headers, body: raw ?? JSON.stringify(body) },
        env,
    );
}

/** The single audit entry the request wrote. */
function auditEntry(): AuditEntry {
    expect(writeAudit).toHaveBeenCalledTimes(1);
    return vi.mocked(writeAudit).mock.calls[0]![1];
}

/** The token in the response's session cookie, or `null` when it set none. */
function cookieToken(res: Response): string | null {
    const header = res.headers.get('Set-Cookie') ?? '';
    const match = header.match(new RegExp(`^${COOKIE}=([^;]+)`));
    return match?.[1] ?? null;
}

describe('POST /login/password/reset', () => {
    describe('session', () => {
        it('answers 401 without a session cookie, before reading the user', async () => {
            const res = await reset(undefined, { cookie: null });
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
        });

        it('answers 401 to a signed-in (stage 2) session', async () => {
            vi.mocked(getSession).mockResolvedValue(
                session({ stage: 'authenticated' }),
            );
            const res = await reset();
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
        });

        it('answers 413 to a body over 4 KB', async () => {
            const res = await reset({ newPassword: 'x'.repeat(5000) });
            expect(res.status).toBe(413);
            expect(getUser).not.toHaveBeenCalled();
        });
    });

    describe('audit', () => {
        it("logs under the session's user, not anything in the body", async () => {
            await reset({
                newPassword: NEW_PASSWORD,
                username: 'someone-else',
            });
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                username: 'sakura',
                action: 'auth.password.reset',
                ip: IP,
                userAgent: 'vitest',
            });
        });
    });

    describe('request body', () => {
        it.each<[string, { body?: unknown; raw?: string }]>([
            ['invalid JSON', { raw: '{not json' }],
            ['no newPassword', { body: {} }],
            ['a non-string newPassword', { body: { newPassword: 12345678 } }],
            ['a JSON null', { body: null }],
        ])('answers 400 to %s', async (_, { body, raw }) => {
            const res = await reset(body, { raw });
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ error: 'Malformed request' });
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'malformed_request' },
            });
            expect(getUser).not.toHaveBeenCalled();
        });
    });

    describe('user checks', () => {
        it('loads the user named by the session', async () => {
            await reset();
            expect(getUser).toHaveBeenCalledWith(db, 'sakura');
        });

        it('answers 401 when the user no longer exists', async () => {
            vi.mocked(getUser).mockResolvedValue(null);
            const res = await reset();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'unknown_user' },
            });
        });

        it('answers 401 when no reset is pending, so a normal session cannot change the password', async () => {
            vi.mocked(getUser).mockResolvedValue(
                user({ password_reset_required: false }),
            );
            const res = await reset();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ error: 'Invalid attempt' });
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'reset_not_required' },
            });
            expect(replaceTemporaryPassword).not.toHaveBeenCalled();
        });

        it('answers 401 with the login message when the temporary password expired', async () => {
            vi.mocked(getUser).mockResolvedValue(
                user({ password_expired: true }),
            );
            const res = await reset();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({
                error: 'Password expired, please contact the Administrator',
            });
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'password_expired' },
            });
            expect(replaceTemporaryPassword).not.toHaveBeenCalled();
        });
    });

    describe('new password', () => {
        it.each([
            ['under 8 characters', 'short12'],
            ['over 64 characters', 'x'.repeat(65)],
            ['a control character', 'tab\there ok'],
        ])('answers 400 to a password with %s', async (_, newPassword) => {
            const res = await reset({ newPassword });
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({
                error: 'Password must be 8 to 64 characters',
            });
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'password_rejected' },
            });
            // A refused password never costs a scrypt run
            expect(verifyPassword).not.toHaveBeenCalled();
            expect(hashPassword).not.toHaveBeenCalled();
        });

        it('accepts exactly 8 and 64 characters, counting an emoji as one', async () => {
            for (const newPassword of ['12345678', '🌸'.repeat(64)]) {
                const res = await reset({ newPassword });
                expect(res.status).toBe(200);
            }
        });

        it('answers 400 to the temporary password itself', async () => {
            vi.mocked(verifyPassword).mockResolvedValue(true);
            const res = await reset();
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({
                error: 'Choose a different password',
            });
            expect(verifyPassword).toHaveBeenCalledWith(
                NEW_PASSWORD,
                '$scrypt$temporary-hash',
            );
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'same_password' },
            });
            expect(hashPassword).not.toHaveBeenCalled();
        });
    });

    describe('replacing the password', () => {
        it('saves the new hash and moves the session to a new token', async () => {
            const res = await reset();
            expect(res.status).toBe(200);
            expect(hashPassword).toHaveBeenCalledWith(NEW_PASSWORD);

            const [, userId, passwordHash, oldHash, newHash] = vi.mocked(
                replaceTemporaryPassword,
            ).mock.calls[0]!;
            expect(userId).toBe(USER_ID);
            expect(passwordHash).toBe(NEW_HASH);
            expect(oldHash).toEqual(hash);
            expect(newHash).not.toEqual(hash);

            // The cookie carries the token whose hash the session moved to
            const newToken = cookieToken(res);
            expect(newToken).not.toBeNull();
            expect(newToken).not.toBe(token);
            expect(await hashToken(newToken!)).toEqual(newHash);
        });

        it('records the id of the token the session continues under', async () => {
            const res = await reset();
            expect(auditEntry().sessionId).toBe(publicId(cookieToken(res)!));
        });

        it('sends no notice, as only account setup reaches this route', async () => {
            expect((await reset()).status).toBe(200);
            expect(send).not.toHaveBeenCalled();
        });

        it("revokes the user's other sessions, keeping the new one", async () => {
            vi.mocked(revokeOtherSessions).mockResolvedValue(2);
            await reset();
            const newHash = vi.mocked(replaceTemporaryPassword).mock
                .calls[0]![4];
            expect(revokeOtherSessions).toHaveBeenCalledWith(
                db,
                USER_ID,
                newHash,
            );
            expect(auditEntry()).toMatchObject({
                result: 'success',
                details: { revokedSessions: 2 },
            });
        });

        it('answers 401 when the session or the pending reset changed mid-request', async () => {
            vi.mocked(replaceTemporaryPassword).mockResolvedValue(false);
            const res = await reset();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'session_invalid' },
            });
            expect(revokeOtherSessions).not.toHaveBeenCalled();
            expect(cookieToken(res)).toBeNull();
        });

        it.each([
            [false, 'enroll-passkey'],
            [true, 'check-passkey'],
        ])('answers next: %s passkeys → %s', async (hasPasskeys, next) => {
            vi.mocked(hasPasskey).mockResolvedValue(hasPasskeys);
            const res = await reset();
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ next });
            expect(auditEntry()).toMatchObject({
                result: 'success',
                details: { next },
            });
        });

        it('sets a Secure, HttpOnly, SameSite=Strict cookie that expires in 5 minutes', async () => {
            const before = Date.now();
            const res = await reset();
            const header = res.headers.get('Set-Cookie') ?? '';
            expect(header).toMatch(/; Secure/);
            expect(header).toMatch(/; HttpOnly/);
            expect(header).toMatch(/; SameSite=Strict/);
            const expires = Date.parse(header.match(/Expires=([^;]+)/)![1]!);
            // Cookie dates have one-second precision
            expect(expires).toBeGreaterThanOrEqual(
                Math.floor(before / 1000) * 1000 + 5 * 60_000 - 1000,
            );
            expect(expires).toBeLessThanOrEqual(Date.now() + 5 * 60_000);
        });
    });
});

describe('POST /login/password', () => {
    const signIn = () =>
        app().request(
            '/',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: 'sakura',
                    password: 'temporary',
                }),
            },
            env,
        );

    beforeEach(() => {
        vi.mocked(transaction).mockImplementation((_db, work) => work());
        vi.mocked(createSession).mockResolvedValue(undefined as never);
        vi.mocked(resetFailedLogins).mockResolvedValue(undefined);
    });

    it('records the id of the session it creates', async () => {
        vi.mocked(verifyPassword).mockResolvedValue(true);

        const res = await signIn();

        expect(res.status).toBe(200);
        expect(auditEntry()).toMatchObject({
            action: 'auth.login',
            result: 'success',
            sessionId: publicId(cookieToken(res)!),
        });
    });

    it('records no session id for a refused attempt', async () => {
        vi.mocked(getUser).mockResolvedValue(null);

        await signIn();

        expect(createSession).not.toHaveBeenCalled();
        expect(auditEntry().sessionId).toBeUndefined();
    });
});

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
