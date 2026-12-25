// Specs for POST /v2/admin/login/passkey/options
// and /v2/admin/login/passkey/verify.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { createApp } from '~/app';
import {
    IDLE_TIMEOUT_MINUTES,
    PASSKEY_BODY_MAX_BYTES,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    clearChallenge,
    getPasskey,
    getPendingChallenge,
    getSession,
    getUser,
    listPasskeys,
    promoteSession,
    saveChallenge,
    transaction,
    updatePasskeyCounter,
    writeAudit,
    type AuditEntry,
    type Passkey,
    type SessionRow,
    type UserLogin,
} from '../lib/sql.ts';
import { hashToken, newSessionToken } from '../lib/tokens.ts';

// Keep requestMeta, which lives in the same module
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    getUser: vi.fn(),
    listPasskeys: vi.fn(),
    saveChallenge: vi.fn(),
    getPendingChallenge: vi.fn(),
    getPasskey: vi.fn(),
    promoteSession: vi.fn(),
    updatePasskeyCounter: vi.fn(),
    transaction: vi.fn(),
    clearChallenge: vi.fn(),
    writeAudit: vi.fn(),
}));
// Keep generateAuthenticationOptions real for the options route; a real assertion
// needs an authenticator, so the verify route's check is mocked
vi.mock('@simplewebauthn/server', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@simplewebauthn/server')>()),
    verifyAuthenticationResponse: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const HANDLE = Buffer.alloc(64, 7);
const IP = '203.0.113.7';
const CHALLENGE = 'login-challenge';
const CREDENTIAL_ID = 'phone-credential-id';

const limit = vi.fn();

/** The dev WebAuthn settings from .env.example, and a rate limit that `limit` answers. */
const env = {
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGIN: ORIGIN,
    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
    ADMIN_AUTH_RATE_LIMIT: { limit },
} as unknown as Env;

/** What startAuthentication() sends. */
const CREDENTIAL = {
    id: CREDENTIAL_ID,
    rawId: CREDENTIAL_ID,
    type: 'public-key',
    response: {
        clientDataJSON: 'e30',
        authenticatorData: 'AAAA',
        signature: 'AAAA',
    },
    clientExtensionResults: {},
};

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
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    vi.mocked(clearChallenge).mockResolvedValue(undefined);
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

/** The same session once the passkey step has signed it in. */
function signedIn(overrides: Partial<SessionRow> = {}): SessionRow {
    return session({
        stage: 'authenticated',
        absolute_expires_at: new Date('2026-11-23T16:00:00.000Z'),
        idle_expires_at: new Date('2026-11-23T12:15:00.000Z'),
        ...overrides,
    });
}

/** A user who has set their own password and enrolled a passkey. */
function user(overrides: Partial<UserLogin> = {}): UserLogin {
    return {
        id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        password_hash: '$scrypt$hash',
        role: 'user',
        password_reset_required: false,
        password_expired: false,
        disabled: false,
        locked: false,
        webauthn_user_handle: HANDLE,
        ...overrides,
    };
}

/** A stored synced passkey. */
function passkey(overrides: Partial<Passkey> = {}): Passkey {
    return {
        public_key_cose: Buffer.from([1, 2, 3, 4]),
        sign_count: 5,
        transports: ['internal', 'hybrid'],
        backup_eligible: true,
        ...overrides,
    };
}

/** Calls a route through the whole app, as the admin panel would. */
function post(
    path: 'options' | 'verify',
    {
        cookie = token,
        payload,
    }: { cookie?: string | null; payload?: string } = {},
) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
    };
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        `/v2/admin/login/passkey/${path}`,
        { method: 'POST', headers, body: payload },
        env,
    );
}

/** The single audit entry the request wrote. */
function auditEntry(): AuditEntry {
    expect(writeAudit).toHaveBeenCalledTimes(1);
    return vi.mocked(writeAudit).mock.calls[0]![1];
}

/** The token in the response's session cookie, or `null` if it sets none. */
function cookieToken(res: Response): string | null {
    const header = res.headers.get('Set-Cookie') ?? '';
    const match = new RegExp(`^${COOKIE}=([^;]+);`).exec(header);
    return match?.[1] ?? null;
}

describe('POST /login/passkey/options', () => {
    const options = (opts?: Parameters<typeof post>[1]) =>
        post('options', opts);

    beforeEach(() => {
        vi.mocked(getUser).mockResolvedValue(user());
        vi.mocked(listPasskeys).mockResolvedValue([
            {
                credential_id: CREDENTIAL_ID,
                transports: ['internal', 'hybrid'],
            },
        ]);
        vi.mocked(saveChallenge).mockResolvedValue(USER_ID);
    });

    describe('rate limit', () => {
        it('answers 429 before opening the database once the IP is over the limit', async () => {
            limit.mockResolvedValue({ success: false });
            const res = await options();
            expect(res.status).toBe(429);
            expect(res.headers.get('Retry-After')).toBe('60');
            expect(useAdminDatabase).not.toHaveBeenCalled();
        });

        it('counts the request against the client IP', async () => {
            await options();
            expect(limit).toHaveBeenCalledWith({ key: `admin-auth:${IP}` });
        });
    });

    describe('session', () => {
        it('answers 401 without a session cookie, before reading the session', async () => {
            const res = await options({ cookie: null });
            expect(res.status).toBe(401);
            expect(getSession).not.toHaveBeenCalled();
            expect(auditEntry()).toMatchObject({
                userId: null,
                action: 'auth.passkey.options',
                result: 'failure',
                details: { reason: 'no_session' },
            });
        });

        it('treats a malformed cookie as no cookie', async () => {
            const res = await options({ cookie: 'not-a-token' });
            expect(res.status).toBe(401);
            expect(getSession).not.toHaveBeenCalled();
        });

        it('looks the session up by the hash of the cookie token', async () => {
            await options();
            expect(getSession).toHaveBeenCalledWith(
                db,
                hash,
                IDLE_TIMEOUT_MINUTES,
            );
        });

        it('answers 401 when no row has that hash', async () => {
            vi.mocked(getSession).mockResolvedValue(null);
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'no_session' },
            });
        });

        it.each([
            ['revoked', { revoked: true }],
            ['expired', { expired: true }],
            ['owned by a disabled user', { disabled: true }],
        ] as const)(
            'answers 401 to a session that is %s',
            async (_, overrides) => {
                vi.mocked(getSession).mockResolvedValue(session(overrides));
                const res = await options();
                expect(res.status).toBe(401);
                expect(auditEntry()).toMatchObject({
                    userId: USER_ID,
                    result: 'denied',
                    details: { reason: 'session_invalid' },
                });
                expect(getUser).not.toHaveBeenCalled();
            },
        );

        it('answers 401 to a signed-in (stage 2) session', async () => {
            vi.mocked(getSession).mockResolvedValue(signedIn());
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'wrong_stage' },
            });
            expect(saveChallenge).not.toHaveBeenCalled();
        });

        it('allows the admin app origin with credentials', async () => {
            const res = await options();
            expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
            expect(res.headers.get('Access-Control-Allow-Credentials')).toBe(
                'true',
            );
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
        });

        it('answers 401 while the user still has to reset their password', async () => {
            vi.mocked(getUser).mockResolvedValue(
                user({ password_reset_required: true }),
            );
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'reset_required' },
            });
            expect(listPasskeys).not.toHaveBeenCalled();
        });

        it('answers 401 when the user has no passkey yet', async () => {
            vi.mocked(listPasskeys).mockResolvedValue([]);
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'no_passkeys' },
            });
            expect(saveChallenge).not.toHaveBeenCalled();
        });
    });

    describe('options', () => {
        it('offers every passkey, synced ones included, and requires user verification', async () => {
            const res = await options();
            expect(res.status).toBe(200);
            expect(listPasskeys).toHaveBeenCalledWith(db, USER_ID, false);
            const body = (await res.json()) as {
                rpId: string;
                allowCredentials: { id: string; transports: string[] }[];
                userVerification: string;
            };
            expect(body.rpId).toBe('localhost');
            expect(body.allowCredentials).toEqual([
                {
                    id: CREDENTIAL_ID,
                    type: 'public-key',
                    transports: ['internal', 'hybrid'],
                },
            ]);
            expect(body.userVerification).toBe('required');
        });

        it('saves the challenge it sends on the stage 1 session', async () => {
            const res = await options();
            const body = (await res.json()) as { challenge: string };
            expect(saveChallenge).toHaveBeenCalledWith(
                db,
                hash,
                body.challenge,
                'password_verified',
            );
        });

        it('sends a new challenge each time', async () => {
            const first = (await (await options()).json()) as {
                challenge: string;
            };
            const second = (await (await options()).json()) as {
                challenge: string;
            };
            expect(first.challenge).not.toBe(second.challenge);
        });

        it('logs auth.passkey.options as a success under the session user', async () => {
            await options();
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                action: 'auth.passkey.options',
                result: 'success',
                ip: IP,
                userAgent: 'vitest',
            });
        });

        it('answers 401 when the session ended before the challenge was saved', async () => {
            vi.mocked(saveChallenge).mockResolvedValue(null);
            const res = await options();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ error: 'Invalid attempt' });
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'session_invalid' },
            });
        });
    });
});

describe('POST /login/passkey/verify', () => {
    const verify = (opts: Parameters<typeof post>[1] = {}) =>
        post('verify', {
            payload: JSON.stringify({ credential: CREDENTIAL }),
            ...opts,
        });

    beforeEach(() => {
        vi.mocked(getSession).mockResolvedValue(signedIn());
        vi.mocked(getPendingChallenge).mockResolvedValue({
            user_id: USER_ID,
            pending_challenge: CHALLENGE,
            webauthn_user_handle: HANDLE,
        });
        vi.mocked(getPasskey).mockResolvedValue(passkey());
        vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
            verified: true,
            authenticationInfo: { newCounter: 6 },
        } as Awaited<ReturnType<typeof verifyAuthenticationResponse>>);
        vi.mocked(transaction).mockImplementation((async (
            _db: unknown,
            work: () => Promise<unknown>,
        ) => work()) as typeof transaction);
        vi.mocked(promoteSession).mockResolvedValue({
            user_id: USER_ID,
            absolute_expires_at: new Date('2026-11-23T16:00:00.000Z'),
        });
        vi.mocked(updatePasskeyCounter).mockResolvedValue(undefined);
    });

    describe('request', () => {
        it('answers 429 before opening the database once the IP is over the limit', async () => {
            limit.mockResolvedValue({ success: false });
            const res = await verify();
            expect(res.status).toBe(429);
            expect(useAdminDatabase).not.toHaveBeenCalled();
        });

        it('answers 413 to a body over 16 KB', async () => {
            const res = await verify({
                payload: JSON.stringify({
                    credential: { id: 'x'.repeat(PASSKEY_BODY_MAX_BYTES) },
                }),
            });
            expect(res.status).toBe(413);
            expect(getPendingChallenge).not.toHaveBeenCalled();
        });

        it('records no session id without a session cookie', async () => {
            await verify({ cookie: null });
            expect(auditEntry().sessionId).toBeUndefined();
        });

        it('answers 401 without a session cookie', async () => {
            const res = await verify({ cookie: null });
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                action: 'auth.passkey',
                result: 'failure',
                details: { reason: 'no_session' },
            });
            expect(getPendingChallenge).not.toHaveBeenCalled();
        });
    });

    describe('body', () => {
        it.each([
            ['body that is not JSON', 'not json'],
            ['JSON array', JSON.stringify([CREDENTIAL])],
            ['body without a credential', JSON.stringify({})],
            ['null credential', JSON.stringify({ credential: null })],
            ['string credential', JSON.stringify({ credential: 'abc' })],
            ['credential without an id', JSON.stringify({ credential: {} })],
            [
                'credential with a numeric id',
                JSON.stringify({ credential: { id: 42 } }),
            ],
        ])('answers 401 to a %s', async (_, payload) => {
            const res = await verify({ payload });
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                action: 'auth.passkey',
                result: 'failure',
                details: { reason: 'malformed_request' },
            });
            expect(getPendingChallenge).not.toHaveBeenCalled();
        });
    });

    describe('challenge and key', () => {
        it('loads the challenge saved on the stage 1 session', async () => {
            await verify();
            expect(getPendingChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'password_verified',
            );
        });

        it('answers 401 when no challenge is pending', async () => {
            vi.mocked(getPendingChallenge).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                userId: null,
                details: { reason: 'no_challenge' },
            });
            expect(getPasskey).not.toHaveBeenCalled();
        });

        it("only looks the key up among the challenge user's own", async () => {
            await verify();
            expect(getPasskey).toHaveBeenCalledWith(db, CREDENTIAL_ID, USER_ID);
        });

        it('answers 401 to an unknown credential, logged under the challenge user', async () => {
            vi.mocked(getPasskey).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                result: 'failure',
                details: { reason: 'unknown_credential' },
            });
            expect(verifyAuthenticationResponse).not.toHaveBeenCalled();
        });

        it('accepts a synced passkey, unlike elevation', async () => {
            vi.mocked(getPasskey).mockResolvedValue(
                passkey({ backup_eligible: true }),
            );
            const res = await verify();
            expect(res.status).toBe(200);
        });
    });

    describe('verification', () => {
        it('checks the assertion against the challenge, this relying party and the stored key', async () => {
            await verify();
            expect(verifyAuthenticationResponse).toHaveBeenCalledWith({
                response: CREDENTIAL,
                expectedChallenge: CHALLENGE,
                expectedOrigin: ORIGIN,
                expectedRPID: 'localhost',
                credential: {
                    id: CREDENTIAL_ID,
                    publicKey: new Uint8Array([1, 2, 3, 4]),
                    counter: 5,
                    transports: ['internal', 'hybrid'],
                },
                requireUserVerification: true,
            });
        });

        it('answers 401 and logs the reason when verification throws', async () => {
            vi.mocked(verifyAuthenticationResponse).mockRejectedValue(
                new Error('Unexpected authentication response origin'),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ error: 'Invalid attempt' });
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: {
                    reason: 'verification_failed',
                    error: 'Unexpected authentication response origin',
                },
            });
            expect(promoteSession).not.toHaveBeenCalled();
        });

        it('logs a thrown non-Error as text', async () => {
            vi.mocked(verifyAuthenticationResponse).mockRejectedValue(
                'counter went backwards',
            );
            await verify();
            expect(auditEntry()).toMatchObject({
                details: {
                    reason: 'verification_failed',
                    error: 'counter went backwards',
                },
            });
        });

        it('answers 401 when the assertion does not verify', async () => {
            vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
                verified: false,
            } as Awaited<ReturnType<typeof verifyAuthenticationResponse>>);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: {
                    reason: 'verification_failed',
                    error: 'Passkey not verified',
                },
            });
            expect(promoteSession).not.toHaveBeenCalled();
        });
    });

    describe('signing in', () => {
        it('answers the signed-in session', async () => {
            const res = await verify();
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({
                username: 'sakura',
                displayName: 'Sakura',
                role: 'user',
                idleExpiresAt: '2026-11-23T12:15:00.000Z',
                absoluteExpiresAt: '2026-11-23T16:00:00.000Z',
            });
        });

        it('promotes the session to a new token with the challenge it verified', async () => {
            await verify();
            expect(promoteSession).toHaveBeenCalledTimes(1);
            const [, oldHash, challenge, newHash] =
                vi.mocked(promoteSession).mock.calls[0]!;
            expect(oldHash).toEqual(hash);
            expect(challenge).toBe(CHALLENGE);
            expect(newHash).not.toEqual(hash);
        });

        it('sets a cookie for the new token, never the old one', async () => {
            const res = await verify();
            const newToken = cookieToken(res);
            expect(newToken).not.toBeNull();
            expect(newToken).not.toBe(token);
            const [, , , newHash] = vi.mocked(promoteSession).mock.calls[0]!;
            expect(await hashToken(newToken!)).toEqual(newHash);
        });

        it('makes the cookie a __Host- HttpOnly Strict cookie that ends with the session', async () => {
            const res = await verify();
            const header = res.headers.get('Set-Cookie')!;
            expect(header).toMatch(/; Path=\//);
            expect(header).toMatch(/; Secure/);
            expect(header).toMatch(/; HttpOnly/);
            expect(header).toMatch(/; SameSite=Strict/);
            expect(header).toContain(
                `Expires=${new Date('2026-11-23T16:00:00.000Z').toUTCString()}`,
            );
        });

        it('reads the response from the promoted session', async () => {
            await verify();
            const [, newHash] = vi.mocked(getSession).mock.calls[0]!;
            const [, , , promotedHash] =
                vi.mocked(promoteSession).mock.calls[0]!;
            expect(newHash).toEqual(promotedHash);
        });

        it('stores the new counter and logs the success with the credential', async () => {
            await verify();
            expect(updatePasskeyCounter).toHaveBeenCalledWith(
                db,
                CREDENTIAL_ID,
                6,
            );
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                action: 'auth.passkey',
                result: 'success',
                ip: IP,
                details: { credentialId: CREDENTIAL_ID },
            });
        });

        it('records the id of the token the session continues under', async () => {
            const res = await verify();
            expect(auditEntry().sessionId).toBe(publicId(cookieToken(res)!));
        });

        it('records the stage 1 session when the challenge was used first', async () => {
            vi.mocked(promoteSession).mockResolvedValue(null);
            await verify();
            expect(auditEntry().sessionId).toBe(publicId(token));
        });

        it('promotes, stores the counter and logs in one transaction', async () => {
            vi.mocked(transaction).mockImplementation((async (
                _db: unknown,
                work: () => Promise<unknown>,
            ) => {
                expect(promoteSession).not.toHaveBeenCalled();
                const result = await work();
                expect(updatePasskeyCounter).toHaveBeenCalled();
                expect(writeAudit).toHaveBeenCalled();
                return result;
            }) as typeof transaction);
            const res = await verify();
            expect(res.status).toBe(200);
            expect(transaction).toHaveBeenCalledTimes(1);
            expect(transaction).toHaveBeenCalledWith(db, expect.any(Function));
        });

        it('answers 401 without storing the counter when the challenge was used first', async () => {
            vi.mocked(promoteSession).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(cookieToken(res)).toBeNull();
            expect(updatePasskeyCounter).not.toHaveBeenCalled();
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'challenge_used' },
            });
        });

        it('answers 401 without a cookie when the promoted session cannot be read back', async () => {
            vi.mocked(getSession).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(cookieToken(res)).toBeNull();
        });
    });

    describe('challenge cleanup', () => {
        it('clears the stage 1 challenge after a failed verify', async () => {
            vi.mocked(verifyAuthenticationResponse).mockRejectedValue(
                new Error('bad signature'),
            );
            await verify();
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'password_verified',
            );
        });

        it('clears it after a malformed request', async () => {
            await verify({ payload: 'not json' });
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'password_verified',
            );
        });

        it('clears it after an oversized body', async () => {
            await verify({
                payload: JSON.stringify({
                    credential: { id: 'x'.repeat(PASSKEY_BODY_MAX_BYTES) },
                }),
            });
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'password_verified',
            );
        });

        it('leaves a successful sign-in alone', async () => {
            await verify();
            expect(clearChallenge).not.toHaveBeenCalled();
        });
    });
});

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
