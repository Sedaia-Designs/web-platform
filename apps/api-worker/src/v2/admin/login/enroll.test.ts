// AI-written at the user's request: specs for POST /v2/admin/login/enroll/options.
import { Buffer } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    getSession,
    getUser,
    listPasskeys,
    saveChallenge,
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
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    revokeSession: vi.fn(),
    getUser: vi.fn(),
    listPasskeys: vi.fn(),
    saveChallenge: vi.fn(),
    writeAudit: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const HANDLE = Buffer.alloc(64, 7);
const IP = '203.0.113.7';

/** The dev WebAuthn settings from .env.example, and a rate limit that always allows. */
const env = {
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGIN: ORIGIN,
    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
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
    vi.mocked(getUser).mockResolvedValue(user());
    vi.mocked(listPasskeys).mockResolvedValue([]);
    vi.mocked(saveChallenge).mockResolvedValue(USER_ID);
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    ({ token, hash } = await newSessionToken());
});

/** A live stage 1 session, as the password step or the reset leaves it. */
function session(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        role: 'user',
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

/** A user who has finished the password reset and has no passkeys yet. */
function user(overrides: Partial<UserLogin> = {}): UserLogin {
    return {
        id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        password_hash: '$scrypt$new-hash',
        role: 'user',
        password_reset_required: false,
        password_expired: false,
        disabled: false,
        locked: false,
        webauthn_user_handle: HANDLE,
        ...overrides,
    };
}

/** Calls the route through the whole app, as the admin panel would. */
function options({
    cookie = token,
    bindings = env,
}: { cookie?: string | null; bindings?: Env } = {}) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
    };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        '/v2/admin/login/enroll/options',
        { method: 'POST', headers },
        bindings,
    );
}

/** The single audit entry the request wrote. */
function auditEntry(): AuditEntry {
    expect(writeAudit).toHaveBeenCalledTimes(1);
    return vi.mocked(writeAudit).mock.calls[0]![1];
}

describe('POST /login/enroll/options', () => {
    describe('session', () => {
        it('answers 401 without a session cookie, before reading the user', async () => {
            const res = await options({ cookie: null });
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
        });

        it('answers 401 to a signed-in (stage 2) session', async () => {
            vi.mocked(getSession).mockResolvedValue(
                session({ stage: 'authenticated' }),
            );
            const res = await options();
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
        });

        it('allows the admin app origin with credentials', async () => {
            const res = await options();
            expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
            expect(res.headers.get('Access-Control-Allow-Credentials')).toBe(
                'true',
            );
        });
    });

    describe('audit', () => {
        it("logs as auth.enroll.options under the session's user", async () => {
            await options();
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                username: 'sakura',
                action: 'auth.enroll.options',
                ip: IP,
                userAgent: 'vitest',
            });
        });
    });

    describe('user checks', () => {
        it('loads the user named by the session', async () => {
            await options();
            expect(getUser).toHaveBeenCalledWith(db, 'sakura');
        });

        it('answers 401 when the user no longer exists', async () => {
            vi.mocked(getUser).mockResolvedValue(null);
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'unknown_user' },
            });
            expect(saveChallenge).not.toHaveBeenCalled();
        });

        it('answers 401 while the password reset is still pending', async () => {
            vi.mocked(getUser).mockResolvedValue(
                user({ password_reset_required: true }),
            );
            const res = await options();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ error: 'Invalid attempt' });
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'reset_required' },
            });
            expect(listPasskeys).not.toHaveBeenCalled();
            expect(saveChallenge).not.toHaveBeenCalled();
        });

        it("checks all of the user's passkeys, synced ones included", async () => {
            await options();
            expect(listPasskeys).toHaveBeenCalledWith(db, USER_ID, false);
        });

        it('answers 401 when the user already has a passkey', async () => {
            vi.mocked(listPasskeys).mockResolvedValue([
                { credential_id: 'existing', transports: ['usb'] },
            ]);
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'already_enrolled' },
            });
            expect(saveChallenge).not.toHaveBeenCalled();
        });
    });

    describe('registration options', () => {
        it('answers options for this user and relying party', async () => {
            const res = await options();
            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body).toMatchObject({
                rp: { name: 'Sedaia Designs Admin', id: 'localhost' },
                user: {
                    // The database's handle, so every passkey names this user
                    id: HANDLE.toString('base64url'),
                    name: 'sakura',
                    displayName: 'Sakura',
                },
                attestation: 'none',
                excludeCredentials: [],
                authenticatorSelection: {
                    residentKey: 'preferred',
                    userVerification: 'required',
                },
            });
            expect(typeof body.challenge).toBe('string');
        });

        it('saves the same challenge it sends, on this stage 1 session', async () => {
            const res = await options();
            const { challenge } = await res.json();
            expect(saveChallenge).toHaveBeenCalledWith(
                db,
                hash,
                challenge,
                'password_verified',
            );
        });

        it('sends a new challenge on every call', async () => {
            const first = await (await options()).json();
            const second = await (await options()).json();
            expect(first.challenge).not.toBe(second.challenge);
        });

        it('audits success only once the challenge is saved', async () => {
            await options();
            expect(auditEntry()).toMatchObject({ result: 'success' });
            expect(
                vi.mocked(saveChallenge).mock.invocationCallOrder[0],
            ).toBeLessThan(vi.mocked(writeAudit).mock.invocationCallOrder[0]!);
        });

        it('answers 401 when the session changed before the challenge was saved', async () => {
            vi.mocked(saveChallenge).mockResolvedValue(null);
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'session_invalid' },
            });
        });

        it('answers 500 without saving a challenge when the WebAuthn settings are missing', async () => {
            const res = await options({
                bindings: { ...env, WEBAUTHN_RP_ID: '' } as Env,
            });
            expect(res.status).toBe(500);
            expect(saveChallenge).not.toHaveBeenCalled();
        });
    });
});
