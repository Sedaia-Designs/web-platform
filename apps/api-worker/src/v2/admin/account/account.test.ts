// Specs for the /v2/admin/account routes: the profile, password, passkeys and sessions.
import { Buffer } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyRegistrationResponse } from '@simplewebauthn/server';
import { createApp } from '~/app';
import {
    ACCOUNT_PASSKEYS_MAX,
    IDLE_TIMEOUT_MINUTES,
    REGISTRATION_CHALLENGE_PREFIX,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import { hashPassword, verifyPassword } from '../lib/password.ts';
import {
    changePassword,
    clearChallenge,
    consumeChallenge,
    consumeDanger,
    deletePasskey,
    getAccount,
    getAccountPasskey,
    getPendingChallenge,
    getSession,
    getUser,
    insertPasskey,
    listAccountPasskeys,
    listAccountSessions,
    lockAccountPasskeys,
    recordFailedLogin,
    renamePasskey,
    resetFailedLogins,
    revokeAccountSession,
    revokeOtherSessions,
    rotateSessionToken,
    saveChallenge,
    touchSession,
    transaction,
    updateDisplayName,
    writeAudit,
    type AccountRow,
    type AuditEntry,
    type PasskeySummaryRow,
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
    touchSession: vi.fn(),
    revokeSession: vi.fn(),
    consumeDanger: vi.fn(),
    clearChallenge: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
    getUser: vi.fn(),
    getAccount: vi.fn(),
    updateDisplayName: vi.fn(),
    changePassword: vi.fn(),
    rotateSessionToken: vi.fn(),
    revokeOtherSessions: vi.fn(),
    resetFailedLogins: vi.fn(),
    recordFailedLogin: vi.fn(),
    listAccountPasskeys: vi.fn(),
    getAccountPasskey: vi.fn(),
    lockAccountPasskeys: vi.fn(),
    renamePasskey: vi.fn(),
    deletePasskey: vi.fn(),
    insertPasskey: vi.fn(),
    saveChallenge: vi.fn(),
    getPendingChallenge: vi.fn(),
    consumeChallenge: vi.fn(),
    listAccountSessions: vi.fn(),
    revokeAccountSession: vi.fn(),
}));
// scrypt is slow and memory-hard; checkPassword stays real
vi.mock('../lib/password.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/password.ts')>()),
    verifyPassword: vi.fn(),
    hashPassword: vi.fn(),
}));
// Keep generateRegistrationOptions real; a real attestation needs an authenticator
vi.mock('@simplewebauthn/server', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@simplewebauthn/server')>()),
    verifyRegistrationResponse: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-1111-1111-111111111111';
const CREATED_AT = new Date('2026-12-01T10:00:00.000Z');
const CHALLENGE = 'registration-challenge';
const MARKED = `${REGISTRATION_CHALLENGE_PREFIX}${CHALLENGE}`;

const env = {
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGIN: ORIGIN,
    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
    ADMIN_AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
} as unknown as Env;

let token: string;
let hash: Uint8Array;

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    vi.mocked(writeAudit).mockResolvedValue(undefined);
    vi.mocked(clearChallenge).mockResolvedValue(undefined);
    vi.mocked(consumeDanger).mockResolvedValue(true);
    vi.mocked(getUser).mockResolvedValue(user());
    ({ token, hash } = await newSessionToken());
});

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

function user(overrides: Partial<UserLogin> = {}): UserLogin {
    return {
        id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        password_hash: '$scrypt$stored',
        role: 'sudoer',
        password_reset_required: false,
        password_expired: false,
        disabled: false,
        locked: false,
        webauthn_user_handle: Buffer.alloc(64, 7),
        ...overrides,
    };
}

function account(overrides: Partial<AccountRow> = {}): AccountRow {
    return {
        username: 'sakura',
        display_name: 'Sakura',
        role: 'sudoer',
        created_at: CREATED_AT,
        ...overrides,
    };
}

function passkey(
    overrides: Partial<PasskeySummaryRow> = {},
): PasskeySummaryRow {
    return {
        credential_id: 'key-1',
        nickname: null,
        transports: ['usb'],
        backup_eligible: false,
        created_at: CREATED_AT,
        last_used_at: null,
        ...overrides,
    };
}

/** Calls an account route through the whole app, as the admin panel would. */
function call(
    method: string,
    path: string,
    body?: unknown,
    { cookie = token }: { cookie?: string | null } = {},
) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': '203.0.113.7',
        'User-Agent': 'vitest',
    };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return createApp().request(
        `/v2/admin/account${path}`,
        {
            method,
            headers,
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        env,
    );
}

/** A response's JSON body, with its fields left unchecked. */
async function json(res: Response): Promise<Record<string, unknown>> {
    return (await res.json()) as Record<string, unknown>;
}

/** The audit entries written, as `[action, result, details]`. */
function audits() {
    return vi
        .mocked(writeAudit)
        .mock.calls.map(([, entry]: [unknown, AuditEntry]) => [
            entry.action,
            entry.result,
            entry.details,
        ]);
}

describe('the guard', () => {
    it('answers 401 without a session cookie', async () => {
        const res = await call('GET', '', undefined, { cookie: null });
        expect(res.status).toBe(401);
        expect(getAccount).not.toHaveBeenCalled();
    });

    it('answers 401 to a stage 1 session', async () => {
        vi.mocked(getSession).mockResolvedValue(
            session({ stage: 'password_verified' }),
        );
        expect((await call('GET', '/passkeys')).status).toBe(401);
    });
});

describe('GET /account', () => {
    it("answers the session user's profile", async () => {
        vi.mocked(getAccount).mockResolvedValue(account());
        const res = await call('GET', '');
        expect(res.status).toBe(200);
        expect(await json(res)).toEqual({
            username: 'sakura',
            displayName: 'Sakura',
            role: 'sudoer',
            createdAt: CREATED_AT.toISOString(),
        });
        expect(getAccount).toHaveBeenCalledWith(db, USER_ID);
    });
});

describe('PATCH /account', () => {
    it('trims and saves the display name, and audits the change', async () => {
        vi.mocked(updateDisplayName).mockResolvedValue(
            account({ display_name: 'Sakura S.' }),
        );
        const res = await call('PATCH', '', { displayName: '  Sakura S.  ' });
        expect(res.status).toBe(200);
        expect((await json(res)).displayName).toBe('Sakura S.');
        expect(updateDisplayName).toHaveBeenCalledWith(
            db,
            USER_ID,
            'Sakura S.',
        );
        expect(audits()).toEqual([
            [
                'account.profile.update',
                'success',
                { from: 'Sakura', to: 'Sakura S.' },
            ],
        ]);
    });

    it.each([
        ['missing', {}],
        ['blank', { displayName: '   ' }],
        ['too long', { displayName: 'x'.repeat(101) }],
        ['not a string', { displayName: 42 }],
    ])('answers 400 when the name is %s', async (_, body) => {
        const res = await call('PATCH', '', body);
        expect(res.status).toBe(400);
        expect(updateDisplayName).not.toHaveBeenCalled();
    });
});

describe('POST /account/password', () => {
    const body = {
        currentPassword: 'old password',
        newPassword: 'new password',
    };

    beforeEach(() => {
        // The current password matches; the new one differs from it
        vi.mocked(verifyPassword).mockImplementation(
            async (password) => password === 'old password',
        );
        vi.mocked(hashPassword).mockResolvedValue('$scrypt$new');
        vi.mocked(changePassword).mockResolvedValue(true);
        vi.mocked(rotateSessionToken).mockResolvedValue(
            new Date('2026-12-24T16:00:00.000Z'),
        );
        vi.mocked(revokeOtherSessions).mockResolvedValue(2);
        vi.mocked(resetFailedLogins).mockResolvedValue(undefined);
        vi.mocked(recordFailedLogin).mockResolvedValue(null as never);
    });

    it('replaces the password, signs out other sessions and moves this one to a new token', async () => {
        const res = await call('POST', '/password', body);
        expect(res.status).toBe(204);
        expect(changePassword).toHaveBeenCalledWith(db, USER_ID, '$scrypt$new');

        const [, oldHash, newHash] =
            vi.mocked(rotateSessionToken).mock.calls[0]!;
        expect(oldHash).toEqual(hash);
        expect(newHash).not.toEqual(hash);
        expect(revokeOtherSessions).toHaveBeenCalledWith(db, USER_ID, newHash);
        expect(res.headers.get('Set-Cookie')).toContain(`${COOKIE}=`);
        expect(audits()).toEqual([
            ['account.password.change', 'success', { revokedSessions: 2 }],
        ]);
    });

    it('answers 400 to a wrong current password and counts it toward the lockout', async () => {
        const res = await call('POST', '/password', {
            ...body,
            currentPassword: 'wrong',
        });
        expect(res.status).toBe(400);
        expect((await json(res)).error).toBe(
            'The current password is incorrect',
        );
        expect(recordFailedLogin).toHaveBeenCalled();
        expect(changePassword).not.toHaveBeenCalled();
    });

    it('answers 403 to a locked account without checking the password', async () => {
        vi.mocked(getUser).mockResolvedValue(user({ locked: true }));
        const res = await call('POST', '/password', body);
        expect(res.status).toBe(403);
        expect(verifyPassword).not.toHaveBeenCalled();
    });

    it('answers 400 to a new password that is too short', async () => {
        const res = await call('POST', '/password', {
            ...body,
            newPassword: 'short',
        });
        expect(res.status).toBe(400);
        expect(changePassword).not.toHaveBeenCalled();
    });

    it('answers 400 when the new password is the current one', async () => {
        const res = await call('POST', '/password', {
            ...body,
            newPassword: 'old password',
        });
        expect(res.status).toBe(400);
        expect((await json(res)).error).toBe('Choose a different password');
    });

    it('answers 400 to a malformed body', async () => {
        expect(
            (await call('POST', '/password', { currentPassword: 1 })).status,
        ).toBe(400);
    });

    it('rolls back and answers 401 when the session ended meanwhile', async () => {
        vi.mocked(rotateSessionToken).mockResolvedValue(null);
        const res = await call('POST', '/password', body);
        expect(res.status).toBe(401);
        expect(revokeOtherSessions).not.toHaveBeenCalled();
        expect(audits()).toEqual([
            [
                'account.password.change',
                'denied',
                { reason: 'session_invalid' },
            ],
        ]);
    });
});

describe('GET /account/passkeys', () => {
    it('lists the passkeys, marking device-bound ones', async () => {
        vi.mocked(listAccountPasskeys).mockResolvedValue([
            passkey(),
            passkey({
                credential_id: 'key-2',
                nickname: 'Phone',
                backup_eligible: true,
                transports: ['hybrid', 'internal'],
                last_used_at: CREATED_AT,
            }),
        ]);
        const res = await call('GET', '/passkeys');
        expect(await json(res)).toEqual([
            {
                id: 'key-1',
                nickname: null,
                deviceBound: true,
                transports: ['usb'],
                createdAt: CREATED_AT.toISOString(),
                lastUsedAt: null,
            },
            {
                id: 'key-2',
                nickname: 'Phone',
                deviceBound: false,
                transports: ['hybrid', 'internal'],
                createdAt: CREATED_AT.toISOString(),
                lastUsedAt: CREATED_AT.toISOString(),
            },
        ]);
    });
});

describe('POST /account/passkeys/options', () => {
    beforeEach(() => {
        vi.mocked(listAccountPasskeys).mockResolvedValue([passkey()]);
        vi.mocked(saveChallenge).mockResolvedValue(USER_ID);
    });

    it('needs a password confirmation', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await call('POST', '/passkeys/options');
        expect(res.status).toBe(403);
        expect(await json(res)).toEqual({ error: 'Confirmation required' });
        expect(saveChallenge).not.toHaveBeenCalled();
    });

    it('saves a marked challenge and excludes the keys already registered', async () => {
        const res = await call('POST', '/passkeys/options');
        expect(res.status).toBe(200);
        const options = (await res.json()) as {
            challenge: string;
            excludeCredentials: unknown;
        };
        expect(options.excludeCredentials).toEqual([
            expect.objectContaining({ id: 'key-1' }),
        ]);
        expect(saveChallenge).toHaveBeenCalledWith(
            db,
            hash,
            `${REGISTRATION_CHALLENGE_PREFIX}${options.challenge}`,
            'authenticated',
        );
    });

    it('answers 409 once the account has the most passkeys allowed', async () => {
        vi.mocked(listAccountPasskeys).mockResolvedValue(
            Array.from({ length: ACCOUNT_PASSKEYS_MAX }, (_, i) =>
                passkey({ credential_id: `key-${i}` }),
            ),
        );
        expect((await call('POST', '/passkeys/options')).status).toBe(409);
        expect(saveChallenge).not.toHaveBeenCalled();
    });
});

describe('POST /account/passkeys/verify', () => {
    const credential = { id: 'new-key', response: {} };

    beforeEach(() => {
        vi.mocked(getPendingChallenge).mockResolvedValue({
            user_id: USER_ID,
            pending_challenge: MARKED,
            webauthn_user_handle: Buffer.alloc(64, 7),
        });
        vi.mocked(verifyRegistrationResponse).mockResolvedValue({
            verified: true,
            registrationInfo: {
                credential: {
                    id: 'new-key',
                    publicKey: new Uint8Array([1, 2, 3]),
                    counter: 0,
                    transports: ['usb'],
                },
                credentialDeviceType: 'singleDevice',
            },
        } as never);
        vi.mocked(consumeChallenge).mockResolvedValue(true);
        vi.mocked(lockAccountPasskeys).mockResolvedValue([passkey()]);
        vi.mocked(insertPasskey).mockResolvedValue(undefined);
        vi.mocked(getAccountPasskey).mockResolvedValue(
            passkey({ credential_id: 'new-key', nickname: 'YubiKey' }),
        );
    });

    it('verifies against the unmarked challenge and saves the key with its nickname', async () => {
        const res = await call('POST', '/passkeys/verify', {
            credential,
            nickname: ' YubiKey ',
        });
        expect(res.status).toBe(201);
        expect((await json(res)).id).toBe('new-key');
        expect(verifyRegistrationResponse).toHaveBeenCalledWith(
            expect.objectContaining({ expectedChallenge: CHALLENGE }),
        );
        expect(consumeChallenge).toHaveBeenCalledWith(db, hash, MARKED);
        expect(insertPasskey).toHaveBeenCalledWith(
            db,
            expect.objectContaining({
                credentialId: 'new-key',
                userId: USER_ID,
                backupEligible: false,
                nickname: 'YubiKey',
            }),
        );
    });

    it("refuses the step-up's challenge, which has no mark", async () => {
        vi.mocked(getPendingChallenge).mockResolvedValue({
            user_id: USER_ID,
            pending_challenge: CHALLENGE,
            webauthn_user_handle: Buffer.alloc(64, 7),
        });
        const res = await call('POST', '/passkeys/verify', { credential });
        expect(res.status).toBe(401);
        expect(verifyRegistrationResponse).not.toHaveBeenCalled();
        // The failure uses the challenge up
        expect(clearChallenge).toHaveBeenCalledWith(db, hash, 'authenticated');
    });

    it('answers 401 when the registration does not verify', async () => {
        vi.mocked(verifyRegistrationResponse).mockRejectedValue(
            new Error('Unexpected origin'),
        );
        const res = await call('POST', '/passkeys/verify', { credential });
        expect(res.status).toBe(401);
        expect(insertPasskey).not.toHaveBeenCalled();
    });

    it('saves nothing when another request used the challenge first', async () => {
        vi.mocked(consumeChallenge).mockResolvedValue(false);
        const res = await call('POST', '/passkeys/verify', { credential });
        expect(res.status).toBe(401);
        expect(insertPasskey).not.toHaveBeenCalled();
    });

    it('answers 409 to a key that is already registered', async () => {
        vi.mocked(insertPasskey).mockRejectedValue(
            Object.assign(new Error('duplicate key'), { code: '23505' }),
        );
        const res = await call('POST', '/passkeys/verify', { credential });
        expect(res.status).toBe(409);
        expect(await json(res)).toEqual({
            error: 'This passkey is already registered',
        });
    });

    it('answers 400 to a nickname that is too long', async () => {
        const res = await call('POST', '/passkeys/verify', {
            credential,
            nickname: 'x'.repeat(65),
        });
        expect(res.status).toBe(400);
        expect(verifyRegistrationResponse).not.toHaveBeenCalled();
    });
});

describe('PATCH /account/passkeys/:id', () => {
    it('renames the key, and clears the name when it is blank', async () => {
        vi.mocked(renamePasskey).mockResolvedValue(passkey());
        expect(
            (await call('PATCH', '/passkeys/key-1', { nickname: '' })).status,
        ).toBe(200);
        expect(renamePasskey).toHaveBeenCalledWith(db, USER_ID, 'key-1', null);
    });

    it('answers 404 for a key that is not theirs', async () => {
        vi.mocked(renamePasskey).mockResolvedValue(null);
        const res = await call('PATCH', '/passkeys/other', {
            nickname: 'Mine',
        });
        expect(res.status).toBe(404);
    });
});

describe('DELETE /account/passkeys/:id', () => {
    beforeEach(() => {
        vi.mocked(deletePasskey).mockResolvedValue(true);
    });

    it('needs a password confirmation', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await call('DELETE', '/passkeys/key-1');
        expect(res.status).toBe(403);
        expect(lockAccountPasskeys).not.toHaveBeenCalled();
    });

    it('removes a key when another device-bound one is left', async () => {
        vi.mocked(lockAccountPasskeys).mockResolvedValue([
            passkey(),
            passkey({ credential_id: 'key-2' }),
        ]);
        const res = await call('DELETE', '/passkeys/key-1');
        expect(res.status).toBe(204);
        expect(deletePasskey).toHaveBeenCalledWith(db, USER_ID, 'key-1');
    });

    it('refuses to remove the only passkey', async () => {
        vi.mocked(lockAccountPasskeys).mockResolvedValue([passkey()]);
        const res = await call('DELETE', '/passkeys/key-1');
        expect(res.status).toBe(409);
        expect(deletePasskey).not.toHaveBeenCalled();
        expect(audits()).toEqual([
            [
                'account.passkey.remove',
                'denied',
                { reason: 'last_passkey', credentialId: 'key-1' },
            ],
        ]);
    });

    it("refuses to remove a sudoer's last device-bound key", async () => {
        vi.mocked(lockAccountPasskeys).mockResolvedValue([
            passkey(),
            passkey({ credential_id: 'synced', backup_eligible: true }),
        ]);
        const res = await call('DELETE', '/passkeys/key-1');
        expect(res.status).toBe(409);
        expect(deletePasskey).not.toHaveBeenCalled();
    });

    it("lets a user remove their last device-bound key, as they don't step up", async () => {
        vi.mocked(getSession).mockResolvedValue(session({ role: 'user' }));
        vi.mocked(lockAccountPasskeys).mockResolvedValue([
            passkey(),
            passkey({ credential_id: 'synced', backup_eligible: true }),
        ]);
        expect((await call('DELETE', '/passkeys/key-1')).status).toBe(204);
    });

    it('answers 404 for a key that is not theirs', async () => {
        vi.mocked(lockAccountPasskeys).mockResolvedValue([passkey()]);
        expect((await call('DELETE', '/passkeys/other')).status).toBe(404);
    });
});

describe('/account/sessions', () => {
    it('lists the live sessions, marking this one', async () => {
        vi.mocked(listAccountSessions).mockResolvedValue([
            {
                id: 'abc',
                current: true,
                created_at: CREATED_AT,
                last_activity_at: CREATED_AT,
                ip: '203.0.113.7',
                user_agent: 'vitest',
            },
        ]);
        const res = await call('GET', '/sessions');
        expect(await json(res)).toEqual([
            {
                id: 'abc',
                current: true,
                createdAt: CREATED_AT.toISOString(),
                lastActivityAt: CREATED_AT.toISOString(),
                ip: '203.0.113.7',
                userAgent: 'vitest',
            },
        ]);
        expect(listAccountSessions).toHaveBeenCalledWith(
            db,
            USER_ID,
            hash,
            IDLE_TIMEOUT_MINUTES,
        );
    });

    it('signs out every other session', async () => {
        vi.mocked(revokeOtherSessions).mockResolvedValue(3);
        const res = await call('POST', '/sessions/revoke-others');
        expect(await json(res)).toEqual({ revoked: 3 });
        expect(revokeOtherSessions).toHaveBeenCalledWith(db, USER_ID, hash);
    });

    it('signs out one other session', async () => {
        vi.mocked(revokeAccountSession).mockResolvedValue(true);
        expect((await call('DELETE', '/sessions/abc')).status).toBe(204);
        expect(revokeAccountSession).toHaveBeenCalledWith(
            db,
            USER_ID,
            'abc',
            hash,
        );
    });

    it('answers 404 for an unknown session or this one', async () => {
        vi.mocked(revokeAccountSession).mockResolvedValue(false);
        expect((await call('DELETE', '/sessions/abc')).status).toBe(404);
    });
});
