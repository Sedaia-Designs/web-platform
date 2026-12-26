// Specs for POST /v2/admin/login/enroll/options
// and /v2/admin/login/enroll/verify.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyRegistrationResponse } from '@simplewebauthn/server';
import { createApp } from '~/app';
import {
    PASSKEY_BODY_MAX_BYTES,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    clearChallenge,
    getPendingChallenge,
    getSession,
    getUser,
    insertPasskey,
    listPasskeys,
    promoteSession,
    saveChallenge,
    transaction,
    writeAudit,
    type AuditEntry,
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
    revokeSession: vi.fn(),
    getUser: vi.fn(),
    listPasskeys: vi.fn(),
    saveChallenge: vi.fn(),
    writeAudit: vi.fn(),
    getPendingChallenge: vi.fn(),
    promoteSession: vi.fn(),
    insertPasskey: vi.fn(),
    transaction: vi.fn(),
    clearChallenge: vi.fn(),
}));
// Keep generateRegistrationOptions real for the options route; a real attestation
// needs an authenticator, so the verify route's check is mocked
vi.mock('@simplewebauthn/server', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@simplewebauthn/server')>()),
    verifyRegistrationResponse: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const HANDLE = Buffer.alloc(64, 7);
const IP = '203.0.113.7';

/** The dev WebAuthn settings from .env.example, and a rate limit that always allows. */
const send = vi.fn();
const env = {
    EMAIL: { send },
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
            const body = await res.json<{ challenge: unknown }>();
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

        it('asks a user for no particular kind of passkey', async () => {
            const body = await (
                await options()
            ).json<Record<string, unknown>>();
            expect(body.hints).toEqual([]);
            expect(body.authenticatorSelection).not.toHaveProperty(
                'authenticatorAttachment',
            );
        });

        it.each(['sudoer', 'root'] as const)(
            'asks a %s for a security key',
            async (role) => {
                vi.mocked(getSession).mockResolvedValue(session({ role }));
                const body = await (
                    await options()
                ).json<Record<string, unknown>>();
                expect(body.hints).toEqual(['security-key']);
                expect(body.authenticatorSelection).toMatchObject({
                    authenticatorAttachment: 'cross-platform',
                });
            },
        );

        it('saves the same challenge it sends, on this stage 1 session', async () => {
            const res = await options();
            const { challenge } = await res.json<{ challenge: string }>();
            expect(saveChallenge).toHaveBeenCalledWith(
                db,
                hash,
                challenge,
                'password_verified',
            );
        });

        it('sends a new challenge on every call', async () => {
            const first = await (await options()).json<{ challenge: string }>();
            const second = await (
                await options()
            ).json<{ challenge: string }>();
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

// region Verify
const CHALLENGE = 'enroll-challenge';
/** The id the authenticator reported, as the library returns it after verifying. */
const CREDENTIAL_ID = 'verified-credential-id';
const PUBLIC_KEY = new Uint8Array([1, 2, 3, 4]);
const IDLE_EXPIRES = new Date('2026-11-20T12:15:00.000Z');
const ABSOLUTE_EXPIRES = new Date('2026-11-20T16:00:00.000Z');

/**
 * What startRegistration() sends. Its id differs from {@link CREDENTIAL_ID} on
 * purpose: the stored id must come from the verified result, not the body.
 */
const CREDENTIAL = {
    id: 'body-credential-id',
    rawId: 'body-credential-id',
    type: 'public-key',
    response: { clientDataJSON: 'e30', attestationObject: 'o2Nm' },
    clientExtensionResults: {},
};

type Registration = Awaited<ReturnType<typeof verifyRegistrationResponse>>;
type RegistrationInfo = Extract<
    Registration,
    { verified: true }
>['registrationInfo'];

/** A verified registration of a device-bound key. */
function registration(
    overrides: Partial<RegistrationInfo> = {},
    credential: Partial<RegistrationInfo['credential']> = {},
): Registration {
    return {
        verified: true,
        registrationInfo: {
            fmt: 'none',
            aaguid: '00000000-0000-0000-0000-000000000000',
            credential: {
                id: CREDENTIAL_ID,
                publicKey: PUBLIC_KEY,
                counter: 0,
                transports: ['usb', 'nfc'],
                ...credential,
            },
            credentialType: 'public-key',
            attestationObject: new Uint8Array(0),
            userVerified: true,
            credentialDeviceType: 'singleDevice',
            credentialBackedUp: false,
            origin: ORIGIN,
            rpID: 'localhost',
            ...overrides,
        },
    } as Registration;
}

/** The session after promotion, as getSession loads it by the new token. */
function signedIn(): SessionRow {
    return session({
        stage: 'authenticated',
        idle_expires_at: IDLE_EXPIRES,
        absolute_expires_at: ABSOLUTE_EXPIRES,
    });
}

/** Calls the route through the whole app, as the admin panel would. */
function verify({
    cookie = token,
    payload = JSON.stringify({ credential: CREDENTIAL }),
    bindings = env,
}: { cookie?: string | null; payload?: string; bindings?: Env } = {}) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
        'Content-Type': 'application/json',
    };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        '/v2/admin/login/enroll/verify',
        { method: 'POST', headers, body: payload },
        bindings,
    );
}

/** The new token's hash, as the route passed it to promoteSession. */
function promotedHash(): Uint8Array {
    expect(promoteSession).toHaveBeenCalledTimes(1);
    return vi.mocked(promoteSession).mock.calls[0]![3];
}

/** The raw token in the response's session cookie, or `null` when none was set. */
function cookieToken(res: Response): string | null {
    const header = res.headers.get('Set-Cookie');
    const match = header?.match(new RegExp(`${COOKIE}=([^;]+)`));
    return match?.[1] ?? null;
}

describe('POST /login/enroll/verify', () => {
    beforeEach(() => {
        // The guard loads the stage 1 session by the cookie's hash; the route
        // then reloads the promoted one by the new token's hash
        vi.mocked(getSession).mockImplementation(async (_db, tokenHash) =>
            Buffer.from(tokenHash).equals(Buffer.from(hash))
                ? session()
                : signedIn(),
        );
        vi.mocked(getPendingChallenge).mockResolvedValue({
            user_id: USER_ID,
            pending_challenge: CHALLENGE,
            webauthn_user_handle: HANDLE,
        });
        vi.mocked(verifyRegistrationResponse).mockResolvedValue(registration());
        vi.mocked(transaction).mockImplementation((async (
            _db: unknown,
            work: () => Promise<unknown>,
        ) => work()) as typeof transaction);
        vi.mocked(promoteSession).mockResolvedValue({
            user_id: USER_ID,
            absolute_expires_at: ABSOLUTE_EXPIRES,
        });
        vi.mocked(insertPasskey).mockResolvedValue(undefined);
    });

    describe('session', () => {
        it('answers 401 without a session cookie, before reading the user', async () => {
            const res = await verify({ cookie: null });
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
        });

        it('answers 401 to a signed-in (stage 2) session', async () => {
            vi.mocked(getSession).mockResolvedValue(
                session({ stage: 'authenticated' }),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(getUser).not.toHaveBeenCalled();
        });

        it('answers 413 to a body over 16 KB', async () => {
            const res = await verify({
                payload: JSON.stringify({
                    credential: { id: 'x'.repeat(PASSKEY_BODY_MAX_BYTES) },
                }),
            });
            expect(res.status).toBe(413);
            expect(getUser).not.toHaveBeenCalled();
        });
    });

    describe('audit', () => {
        it("logs as auth.enroll under the session's user", async () => {
            await verify();
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                username: 'sakura',
                action: 'auth.enroll',
                ip: IP,
                userAgent: 'vitest',
            });
        });
    });

    describe('body', () => {
        it.each([
            ['body that is not JSON', 'not json'],
            ['body without a credential', JSON.stringify({})],
            ['null credential', JSON.stringify({ credential: null })],
            ['string credential', JSON.stringify({ credential: 'abc' })],
        ])(
            'answers 401 to a %s, before reading the user',
            async (_, payload) => {
                const res = await verify({ payload });
                expect(res.status).toBe(401);
                expect(auditEntry()).toMatchObject({
                    result: 'failure',
                    details: { reason: 'malformed_request' },
                });
                expect(getUser).not.toHaveBeenCalled();
            },
        );
    });

    describe('user checks', () => {
        it('answers 401 when the user no longer exists', async () => {
            vi.mocked(getUser).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'unknown_user' },
            });
            expect(verifyRegistrationResponse).not.toHaveBeenCalled();
        });

        it('answers 401 while the password reset is still pending', async () => {
            vi.mocked(getUser).mockResolvedValue(
                user({ password_reset_required: true }),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'reset_required' },
            });
            expect(verifyRegistrationResponse).not.toHaveBeenCalled();
        });

        it('answers 401 when the user already has a passkey', async () => {
            vi.mocked(listPasskeys).mockResolvedValue([
                { credential_id: 'existing', transports: ['usb'] },
            ]);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(listPasskeys).toHaveBeenCalledWith(db, USER_ID, false);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'already_enrolled' },
            });
            expect(verifyRegistrationResponse).not.toHaveBeenCalled();
        });
    });

    describe('challenge', () => {
        it('reads the pending challenge from this stage 1 session', async () => {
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
                result: 'failure',
                details: { reason: 'no_challenge' },
            });
            expect(verifyRegistrationResponse).not.toHaveBeenCalled();
        });
    });

    describe('verification', () => {
        it('checks the credential against the saved challenge and this relying party', async () => {
            await verify();
            expect(verifyRegistrationResponse).toHaveBeenCalledWith({
                response: CREDENTIAL,
                expectedChallenge: CHALLENGE,
                expectedOrigin: ORIGIN,
                expectedRPID: 'localhost',
                requireUserVerification: true,
            });
        });

        it('answers 401 and logs the reason when verification throws', async () => {
            vi.mocked(verifyRegistrationResponse).mockRejectedValue(
                new Error('Unexpected registration response challenge'),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ error: 'Invalid attempt' });
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: {
                    reason: 'verification_failed',
                    error: 'Unexpected registration response challenge',
                },
            });
            expect(transaction).not.toHaveBeenCalled();
            expect(insertPasskey).not.toHaveBeenCalled();
        });

        it('answers 401 when the response does not verify', async () => {
            vi.mocked(verifyRegistrationResponse).mockResolvedValue({
                verified: false,
            });
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'verification_failed' },
            });
            expect(insertPasskey).not.toHaveBeenCalled();
        });

        it('answers 500 without verifying when the WebAuthn settings are missing', async () => {
            const res = await verify({
                bindings: { ...env, WEBAUTHN_RP_ID: '' } as Env,
            });
            expect(res.status).toBe(500);
            expect(verifyRegistrationResponse).not.toHaveBeenCalled();
            expect(insertPasskey).not.toHaveBeenCalled();
        });
    });

    describe('saving the passkey', () => {
        it('promotes this session under a new token, using up the challenge', async () => {
            await verify();
            const call = vi.mocked(promoteSession).mock.calls[0]!;
            expect(call[0]).toBe(db);
            expect(call[1]).toEqual(hash);
            expect(call[2]).toBe(CHALLENGE);
            expect(call[3]).not.toEqual(hash);
        });

        it('records the id of the token the session continues under', async () => {
            const res = await verify();
            const cookie = new RegExp(`${COOKIE}=([^;]+)`).exec(
                res.headers.get('Set-Cookie')!,
            )![1]!;
            expect(auditEntry().sessionId).toBe(publicId(cookie));
        });

        it('stores the verified credential for the session user', async () => {
            await verify();
            expect(insertPasskey).toHaveBeenCalledWith(db, {
                credentialId: CREDENTIAL_ID,
                userId: USER_ID,
                publicKeyCose: PUBLIC_KEY,
                signCount: 0,
                transports: ['usb', 'nfc'],
                backupEligible: false,
                nickname: null,
            });
        });

        it('marks a synced (multi-device) key as backup eligible', async () => {
            vi.mocked(verifyRegistrationResponse).mockResolvedValue(
                registration({
                    credentialDeviceType: 'multiDevice',
                    credentialBackedUp: true,
                }),
            );
            await verify();
            expect(insertPasskey).toHaveBeenCalledWith(
                db,
                expect.objectContaining({ backupEligible: true }),
            );
        });

        it.each(['sudoer', 'root'] as const)(
            "answers 409 without saving a %s's synced passkey",
            async (role) => {
                vi.mocked(getSession).mockImplementation(
                    async (_db, tokenHash) =>
                        Buffer.from(tokenHash).equals(Buffer.from(hash))
                            ? session({ role })
                            : signedIn(),
                );
                vi.mocked(verifyRegistrationResponse).mockResolvedValue(
                    registration({ credentialDeviceType: 'multiDevice' }),
                );
                const res = await verify();
                expect(res.status).toBe(409);
                expect(await res.json()).toEqual({
                    error: 'Your role needs a security key, such as a YubiKey, not a synced passkey',
                });
                expect(promoteSession).not.toHaveBeenCalled();
                expect(insertPasskey).not.toHaveBeenCalled();
                expect(auditEntry()).toMatchObject({
                    result: 'denied',
                    details: { reason: 'synced_not_allowed' },
                });
            },
        );

        it.each(['sudoer', 'root'] as const)(
            "saves a %s's security key",
            async (role) => {
                vi.mocked(getSession).mockImplementation(
                    async (_db, tokenHash) =>
                        Buffer.from(tokenHash).equals(Buffer.from(hash))
                            ? session({ role })
                            : signedIn(),
                );
                const res = await verify();
                expect(res.status).toBe(200);
                expect(insertPasskey).toHaveBeenCalledWith(
                    db,
                    expect.objectContaining({ backupEligible: false }),
                );
            },
        );

        it('uses the BE flag, not whether the key is backed up right now', async () => {
            vi.mocked(verifyRegistrationResponse).mockResolvedValue(
                registration({
                    credentialDeviceType: 'multiDevice',
                    credentialBackedUp: false,
                }),
            );
            await verify();
            expect(insertPasskey).toHaveBeenCalledWith(
                db,
                expect.objectContaining({ backupEligible: true }),
            );
        });

        it('stores no transports when the browser reported none', async () => {
            vi.mocked(verifyRegistrationResponse).mockResolvedValue(
                registration({}, { transports: undefined }),
            );
            await verify();
            expect(insertPasskey).toHaveBeenCalledWith(
                db,
                expect.objectContaining({ transports: [] }),
            );
        });

        it('promotes, inserts and audits success in that order, in one transaction', async () => {
            await verify();
            expect(transaction).toHaveBeenCalledTimes(1);
            expect(auditEntry()).toMatchObject({
                result: 'success',
                details: { credentialId: CREDENTIAL_ID, backupEligible: false },
            });
            const order = [
                transaction,
                promoteSession,
                insertPasskey,
                writeAudit,
            ].map((fn) => vi.mocked(fn).mock.invocationCallOrder[0]!);
            expect(order).toEqual([...order].sort((a, b) => a - b));
        });

        it('answers 401 without inserting when the challenge was already used', async () => {
            vi.mocked(promoteSession).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(insertPasskey).not.toHaveBeenCalled();
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'challenge_used' },
            });
            expect(cookieToken(res)).toBeNull();
        });

        it('answers 401 when another user already registered the credential id', async () => {
            vi.mocked(insertPasskey).mockRejectedValue(
                Object.assign(new Error('duplicate key value'), {
                    code: '23505',
                }),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            // Only the failure: the success entry was never reached
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'credential_taken' },
            });
            expect(cookieToken(res)).toBeNull();
        });

        it('answers 500 to any other database error, without a success entry', async () => {
            vi.mocked(insertPasskey).mockRejectedValue(
                new Error('connection lost'),
            );
            const res = await verify();
            expect(res.status).toBe(500);
            expect(writeAudit).not.toHaveBeenCalled();
            expect(cookieToken(res)).toBeNull();
        });
    });

    describe('challenge cleanup', () => {
        it('clears the challenge when verification fails', async () => {
            vi.mocked(verifyRegistrationResponse).mockRejectedValue(
                new Error('Unexpected registration response challenge'),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'password_verified',
            );
        });

        it('clears the challenge when the body is too large', async () => {
            const res = await verify({
                payload: JSON.stringify({
                    credential: { id: 'x'.repeat(PASSKEY_BODY_MAX_BYTES) },
                }),
            });
            expect(res.status).toBe(413);
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'password_verified',
            );
        });

        it('clears the challenge after a database error', async () => {
            vi.mocked(insertPasskey).mockRejectedValue(
                new Error('connection lost'),
            );
            const res = await verify();
            expect(res.status).toBe(500);
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'password_verified',
            );
        });

        it('keeps the failure response when clearing throws', async () => {
            vi.mocked(getPendingChallenge).mockResolvedValue(null);
            vi.mocked(clearChallenge).mockRejectedValue(
                new Error('connection lost'),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ error: 'Invalid attempt' });
        });

        it('does nothing without a session cookie', async () => {
            await verify({ cookie: null });
            expect(clearChallenge).not.toHaveBeenCalled();
        });

        it('sends no notice, as only account setup reaches this route', async () => {
            expect((await verify()).status).toBe(200);
            expect(send).not.toHaveBeenCalled();
        });

        it('leaves a successful enrollment alone', async () => {
            const res = await verify();
            expect(res.status).toBe(200);
            expect(clearChallenge).not.toHaveBeenCalled();
        });
    });

    describe('signing in', () => {
        it('answers the promoted session', async () => {
            const res = await verify();
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({
                username: 'sakura',
                displayName: 'Sakura',
                role: 'user',
                idleExpiresAt: IDLE_EXPIRES.toISOString(),
                absoluteExpiresAt: ABSOLUTE_EXPIRES.toISOString(),
            });
        });

        it('loads the response from the new token', async () => {
            await verify();
            expect(getSession).toHaveBeenLastCalledWith(db, promotedHash(), 15);
        });

        it('sets a cookie with the new token, not the stage 1 one', async () => {
            const res = await verify();
            const newToken = cookieToken(res);
            expect(newToken).not.toBeNull();
            expect(newToken).not.toBe(token);
            expect(await hashToken(newToken!)).toEqual(promotedHash());
            expect(res.headers.get('Set-Cookie')).toMatch(/HttpOnly/i);
            expect(res.headers.get('Set-Cookie')).toMatch(/SameSite=Strict/i);
        });

        it('answers 401 without a cookie when the promoted session is gone', async () => {
            vi.mocked(getSession).mockImplementation(async (_db, tokenHash) =>
                Buffer.from(tokenHash).equals(Buffer.from(hash))
                    ? session()
                    : null,
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(vi.mocked(writeAudit).mock.calls.at(-1)![1]).toMatchObject({
                result: 'failure',
                details: { reason: 'no_session' },
            });
            expect(cookieToken(res)).toBeNull();
        });
    });
});
// endregion

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
