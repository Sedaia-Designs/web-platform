// AI-written at the user's request: specs for POST /v2/admin/auth/elevate/options
// and /v2/admin/auth/elevate/verify.
import { Buffer } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { createApp } from '~/app';
import {
    PASSKEY_BODY_MAX_BYTES,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    clearChallenge,
    elevateSession,
    getPasskey,
    getPendingChallenge,
    getSession,
    listPasskeys,
    saveChallenge,
    touchSession,
    transaction,
    updatePasskeyCounter,
    writeAudit,
    type AuditEntry,
    type Passkey,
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
    listPasskeys: vi.fn(),
    saveChallenge: vi.fn(),
    getPendingChallenge: vi.fn(),
    getPasskey: vi.fn(),
    elevateSession: vi.fn(),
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
const CHALLENGE = 'elevate-challenge';
const CREDENTIAL_ID = 'yubikey-credential-id';
const ELEVATED_UNTIL = new Date('2026-11-23T12:05:00.000Z');

/** The dev WebAuthn settings from .env.example, and a rate limit that always allows. */
const env = {
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGIN: ORIGIN,
    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
    ADMIN_AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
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
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    vi.mocked(clearChallenge).mockResolvedValue(undefined);
    ({ token, hash } = await newSessionToken());
});

/** A live stage 2 sudoer session. */
function session(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        role: 'sudoer',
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

/** A stored device-bound key. */
function passkey(overrides: Partial<Passkey> = {}): Passkey {
    return {
        public_key_cose: Buffer.from([1, 2, 3, 4]),
        sign_count: 5,
        transports: ['usb', 'nfc'],
        backup_eligible: false,
        ...overrides,
    };
}

/** Calls a route through the whole app, as the admin panel would. */
function post(
    path: 'options' | 'verify',
    {
        cookie = token,
        payload,
        bindings = env,
    }: { cookie?: string | null; payload?: string; bindings?: Env } = {},
) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
    };
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        `/v2/admin/auth/elevate/${path}`,
        { method: 'POST', headers, body: payload },
        bindings,
    );
}

/** The single audit entry the request wrote. */
function auditEntry(): AuditEntry {
    expect(writeAudit).toHaveBeenCalledTimes(1);
    return vi.mocked(writeAudit).mock.calls[0]![1];
}

describe('POST /auth/elevate/options', () => {
    const options = (opts?: Parameters<typeof post>[1]) =>
        post('options', opts);

    beforeEach(() => {
        vi.mocked(listPasskeys).mockResolvedValue([
            { credential_id: CREDENTIAL_ID, transports: ['usb', 'nfc'] },
        ]);
        vi.mocked(saveChallenge).mockResolvedValue(USER_ID);
    });

    describe('session', () => {
        it('answers 401 without a session cookie', async () => {
            const res = await options({ cookie: null });
            expect(res.status).toBe(401);
            expect(listPasskeys).not.toHaveBeenCalled();
        });

        it('answers 401 to a stage 1 session', async () => {
            vi.mocked(getSession).mockResolvedValue(
                session({ stage: 'password_verified' }),
            );
            const res = await options();
            expect(res.status).toBe(401);
            expect(listPasskeys).not.toHaveBeenCalled();
        });
    });

    describe('passkeys', () => {
        it('offers only device-bound keys', async () => {
            const res = await options();
            expect(res.status).toBe(200);
            expect(listPasskeys).toHaveBeenCalledWith(db, USER_ID, true);
            const body = (await res.json()) as {
                allowCredentials: { id: string }[];
                userVerification: string;
            };
            expect(body.allowCredentials.map((c) => c.id)).toEqual([
                CREDENTIAL_ID,
            ]);
            expect(body.userVerification).toBe('required');
        });

        it('answers 401 when the user has no device-bound key', async () => {
            vi.mocked(listPasskeys).mockResolvedValue([]);
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'no_device_bound_passkeys' },
            });
            expect(saveChallenge).not.toHaveBeenCalled();
        });
    });

    describe('challenge', () => {
        it('saves the challenge it sends on the stage 2 session', async () => {
            const res = await options();
            const body = (await res.json()) as { challenge: string };
            expect(saveChallenge).toHaveBeenCalledWith(
                db,
                hash,
                body.challenge,
                'authenticated',
            );
        });

        it('logs auth.elevate.options under the session user', async () => {
            await options();
            expect(auditEntry()).toMatchObject({
                userId: USER_ID,
                username: 'sakura',
                action: 'auth.elevate.options',
                result: 'success',
                ip: IP,
            });
        });

        it('answers 401 when the session ended before the challenge was saved', async () => {
            vi.mocked(saveChallenge).mockResolvedValue(null);
            const res = await options();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: { reason: 'session_invalid' },
            });
        });
    });
});

describe('POST /auth/elevate/verify', () => {
    const verify = (opts: Parameters<typeof post>[1] = {}) =>
        post('verify', {
            payload: JSON.stringify({ credential: CREDENTIAL }),
            ...opts,
        });

    beforeEach(() => {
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
        vi.mocked(elevateSession).mockResolvedValue(ELEVATED_UNTIL);
        vi.mocked(updatePasskeyCounter).mockResolvedValue(undefined);
    });

    describe('session', () => {
        it('answers 401 without a session cookie', async () => {
            const res = await verify({ cookie: null });
            expect(res.status).toBe(401);
            expect(getPendingChallenge).not.toHaveBeenCalled();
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
    });

    describe('body', () => {
        it.each([
            ['body that is not JSON', 'not json'],
            ['body without a credential', JSON.stringify({})],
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
                action: 'auth.elevate',
                result: 'failure',
                details: { reason: 'malformed_request' },
            });
            expect(getPendingChallenge).not.toHaveBeenCalled();
        });
    });

    describe('challenge and key', () => {
        it('loads the challenge saved on the stage 2 session', async () => {
            await verify();
            expect(getPendingChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'authenticated',
            );
        });

        it('answers 401 when no challenge is pending', async () => {
            vi.mocked(getPendingChallenge).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                details: { reason: 'no_challenge' },
            });
        });

        it("only looks the key up among the session user's own", async () => {
            await verify();
            expect(getPasskey).toHaveBeenCalledWith(db, CREDENTIAL_ID, USER_ID);
        });

        it('answers 401 to an unknown credential', async () => {
            vi.mocked(getPasskey).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                details: { reason: 'unknown_credential' },
            });
            expect(verifyAuthenticationResponse).not.toHaveBeenCalled();
        });

        it('refuses a syncable key, even one the browser offered', async () => {
            vi.mocked(getPasskey).mockResolvedValue(
                passkey({ backup_eligible: true }),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: {
                    reason: 'not_device_bound',
                    credentialId: CREDENTIAL_ID,
                },
            });
            expect(verifyAuthenticationResponse).not.toHaveBeenCalled();
            expect(elevateSession).not.toHaveBeenCalled();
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
                    transports: ['usb', 'nfc'],
                },
                requireUserVerification: true,
            });
        });

        it('answers 401 and logs the reason when verification throws', async () => {
            vi.mocked(verifyAuthenticationResponse).mockRejectedValue(
                new Error('Unexpected authentication response challenge'),
            );
            const res = await verify();
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ error: 'Invalid attempt' });
            expect(auditEntry()).toMatchObject({
                result: 'denied',
                details: {
                    reason: 'verification_failed',
                    error: 'Unexpected authentication response challenge',
                },
            });
            expect(elevateSession).not.toHaveBeenCalled();
        });

        it('answers 401 when the assertion does not verify', async () => {
            vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
                verified: false,
            } as Awaited<ReturnType<typeof verifyAuthenticationResponse>>);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(elevateSession).not.toHaveBeenCalled();
        });
    });

    describe('elevating', () => {
        it('answers the elevation expiry', async () => {
            const res = await verify();
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({
                elevatedUntil: ELEVATED_UNTIL.toISOString(),
            });
        });

        it('elevates with the challenge it verified, then stores the counter', async () => {
            await verify();
            expect(elevateSession).toHaveBeenCalledWith(db, hash, CHALLENGE);
            expect(updatePasskeyCounter).toHaveBeenCalledWith(
                db,
                CREDENTIAL_ID,
                6,
            );
            expect(auditEntry()).toMatchObject({
                action: 'auth.elevate',
                result: 'success',
                details: { credentialId: CREDENTIAL_ID },
            });
        });

        it('does all of it in one transaction', async () => {
            await verify();
            expect(transaction).toHaveBeenCalledTimes(1);
        });

        it('answers 401 without storing the counter when the challenge was used first', async () => {
            vi.mocked(elevateSession).mockResolvedValue(null);
            const res = await verify();
            expect(res.status).toBe(401);
            expect(updatePasskeyCounter).not.toHaveBeenCalled();
            expect(auditEntry()).toMatchObject({
                result: 'failure',
                details: { reason: 'challenge_used' },
            });
        });
    });

    describe('challenge cleanup', () => {
        it('clears the stage 2 challenge after a failed verify', async () => {
            vi.mocked(verifyAuthenticationResponse).mockRejectedValue(
                new Error('bad signature'),
            );
            await verify();
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'authenticated',
            );
        });

        it('leaves a successful elevation alone', async () => {
            await verify();
            expect(clearChallenge).not.toHaveBeenCalled();
        });
    });
});
