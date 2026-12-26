// Specs for the /v2/admin/account routes: the profile, password, passkeys and sessions.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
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
    listPasskeys,
    deletePasskey,
    getAccount,
    getAccountPasskey,
    getNoticeRecipient,
    getPendingChallenge,
    getSession,
    getUser,
    insertPasskey,
    listAccountPasskeys,
    listAccountSessions,
    lockAccountPasskeys,
    lockNoticeRecipient,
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
    cancelEmailChange,
    emailTaken,
    startEmailChange,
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
    listPasskeys: vi.fn(),
    clearChallenge: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
    getUser: vi.fn(),
    getAccount: vi.fn(),
    updateDisplayName: vi.fn(),
    lockNoticeRecipient: vi.fn(),
    emailTaken: vi.fn(),
    startEmailChange: vi.fn(),
    cancelEmailChange: vi.fn(),
    changePassword: vi.fn(),
    rotateSessionToken: vi.fn(),
    revokeOtherSessions: vi.fn(),
    resetFailedLogins: vi.fn(),
    recordFailedLogin: vi.fn(),
    listAccountPasskeys: vi.fn(),
    getAccountPasskey: vi.fn(),
    getNoticeRecipient: vi.fn(),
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
const TO = 'sakura@example.com';

const send = vi.fn();
const env = {
    EMAIL: { send },
    EMAIL_FROM: 'accounts@noreply.sedaia-designs.org',
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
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
    // No security key: the passkey routes' step-up falls back to the password
    vi.mocked(listPasskeys).mockResolvedValue([]);
    vi.mocked(getUser).mockResolvedValue(user());
    vi.mocked(getNoticeRecipient).mockResolvedValue({
        username: 'sakura',
        email: TO,
    });
    send.mockResolvedValue({ messageId: 'message-1' });
    ({ token, hash } = await newSessionToken());
});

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
        email: 'sakura@example.test',
        role: 'sudoer',
        avatar_key: null,
        created_at: CREATED_AT,
        pending_email: null,
        pending_email_expires_at: null,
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
    {
        cookie = token,
        executionCtx,
    }: {
        cookie?: string | null;
        executionCtx?: Parameters<ReturnType<typeof createApp>['request']>[3];
    } = {},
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
        executionCtx,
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
            email: 'sakura@example.test',
            role: 'sudoer',
            avatarUrl: null,
            createdAt: CREATED_AT.toISOString(),
            pendingEmail: null,
        });
        expect(getAccount).toHaveBeenCalledWith(db, USER_ID);
    });

    it("answers the avatar's URL on the asset CDN", async () => {
        const key = `avatars/${USER_ID}/0123456789abcdef0123456789abcdef.webp`;
        vi.mocked(getAccount).mockResolvedValue(account({ avatar_key: key }));
        const res = await call('GET', '');
        expect((await json(res)).avatarUrl).toBe(
            `https://assets.sedaia-designs.org/${key}`,
        );
    });

    it('answers a null email for an account without one', async () => {
        vi.mocked(getAccount).mockResolvedValue(account({ email: null }));
        const res = await call('GET', '');
        expect((await json(res)).email).toBeNull();
    });
});

describe('PATCH /account', () => {
    it('trims and saves the display name, and audits the change', async () => {
        vi.mocked(updateDisplayName).mockResolvedValue(
            account({ display_name: 'Sakura S.' }),
        );
        const res = await call('PATCH', '', { displayName: '  Sakura S.  ' });
        expect(res.status).toBe(200);
        const body = await json(res);
        expect(body.displayName).toBe('Sakura S.');
        expect(body.email).toBe('sakura@example.test');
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

describe('POST /account/email', () => {
    const NEW = 'new@example.test';
    const EXPIRES = new Date('2026-12-26T12:00:00Z');

    beforeEach(() => {
        vi.mocked(lockNoticeRecipient).mockResolvedValue({
            username: 'sakura',
            email: TO,
        });
        vi.mocked(emailTaken).mockResolvedValue(false);
        vi.mocked(startEmailChange).mockResolvedValue(EXPIRES);
        vi.mocked(getAccount).mockResolvedValue(
            account({
                email: TO,
                pending_email: NEW,
                pending_email_expires_at: EXPIRES,
            }),
        );
    });

    /** The messages handed to `EMAIL.send`, as `[to, subject, text]`. */
    function messages() {
        return send.mock.calls.map(([message]) => {
            const { to, subject, text } = message as {
                to: string;
                subject: string;
                text: string;
            };
            return [to, subject, text];
        });
    }

    it('needs a password confirmation', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await call('POST', '/email', { email: NEW });
        expect(res.status).toBe(403);
        expect(await json(res)).toEqual({ error: 'Confirmation required' });
        expect(startEmailChange).not.toHaveBeenCalled();
    });

    it('trims and lowercases the address and keeps it pending, auditing without it', async () => {
        const res = await call('POST', '/email', {
            email: '  New@Example.TEST ',
        });
        expect(res.status).toBe(200);
        const body = await json(res);
        expect(body.email).toBe(TO);
        expect(body.pendingEmail).toEqual({
            email: NEW,
            expiresAt: EXPIRES.toISOString(),
        });
        expect(body.emailSent).toBe(true);
        expect(lockNoticeRecipient).toHaveBeenCalledWith(db, USER_ID);
        expect(startEmailChange).toHaveBeenCalledWith(
            db,
            USER_ID,
            NEW,
            expect.any(Uint8Array),
            24 * 60,
        );
        expect(audits()).toEqual([
            ['account.email.request', 'success', { hadEmail: true }],
        ]);
    });

    it('emails the new address its link and tells the current one, naming neither', async () => {
        await call('POST', '/email', { email: NEW });
        await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));

        const [confirm, notice] = messages();
        expect(confirm).toEqual([
            NEW,
            'Confirm your email address for Sedaia Designs Admin',
            expect.stringMatching(/\/confirm-email#[A-Za-z0-9_-]{43}\n/),
        ]);
        expect(notice).toEqual([
            TO,
            'A new email address was entered for your account',
            expect.stringContaining(
                'Security notices keep coming here until the new address is confirmed.',
            ),
        ]);
        expect(`${notice![1]} ${notice![2]}`).not.toMatch(/@/);
    });

    it("stores the hash of the link's token, never the token", async () => {
        await call('POST', '/email', { email: NEW });
        const link = messages()[0]![2].match(/#([A-Za-z0-9_-]+)/)![1]!;
        const stored = vi.mocked(startEmailChange).mock.calls[0]![3];
        expect(Buffer.from(stored).toString('base64url')).not.toBe(link);
        expect(JSON.stringify(audits())).not.toContain(link);
    });

    it('emails only the new address when the account had none', async () => {
        vi.mocked(lockNoticeRecipient).mockResolvedValue({
            username: 'sakura',
            email: null,
        });
        expect((await call('POST', '/email', { email: NEW })).status).toBe(200);
        expect(messages().map(([to]) => to)).toEqual([NEW]);
        expect(audits()).toEqual([
            ['account.email.request', 'success', { hadEmail: false }],
        ]);
    });

    it.each([
        ['missing', {}],
        ['not a string', { email: 42 }],
        ['without an @', { email: 'sakura.example.test' }],
        ['with a space', { email: 'sa kura@example.test' }],
        ['too long', { email: `${'x'.repeat(251)}@a.b` }],
        ['with a control character', { email: 'sakura\u0000@example.test' }],
    ])('answers 400 when the address is %s', async (_, body) => {
        const res = await call('POST', '/email', body);
        expect(res.status).toBe(400);
        expect(await json(res)).toEqual({
            error: 'Enter a valid email address',
        });
        expect(startEmailChange).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
    });

    it('answers 400 when the address is the current one', async () => {
        const res = await call('POST', '/email', { email: TO.toUpperCase() });
        expect(res.status).toBe(400);
        expect(startEmailChange).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
        expect(audits()).toEqual([
            ['account.email.request', 'failure', { reason: 'same_email' }],
        ]);
    });

    it('answers 409 when another account has the address', async () => {
        vi.mocked(emailTaken).mockResolvedValue(true);
        const res = await call('POST', '/email', { email: NEW });
        expect(res.status).toBe(409);
        expect(await json(res)).toEqual({
            error: 'That email is already taken',
        });
        expect(emailTaken).toHaveBeenCalledWith(db, NEW, USER_ID);
        expect(startEmailChange).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
        expect(audits()).toEqual([
            ['account.email.request', 'failure', { reason: 'email_taken' }],
        ]);
    });

    it('answers 401 when the user is gone', async () => {
        vi.mocked(lockNoticeRecipient).mockResolvedValue(null);
        expect((await call('POST', '/email', { email: NEW })).status).toBe(401);
        expect(startEmailChange).not.toHaveBeenCalled();
    });

    it("answers emailSent: false and audits the code when the link can't be sent", async () => {
        send.mockRejectedValue(new Error(`refused ${NEW}`));
        const res = await call('POST', '/email', { email: NEW });
        expect(res.status).toBe(200);
        expect((await json(res)).emailSent).toBe(false);
        expect(audits()).toEqual([
            ['account.email.request', 'success', { hadEmail: true }],
            [
                'account.email.request',
                'failure',
                { reason: 'email_not_sent', code: 'unknown' },
            ],
        ]);
        await vi.waitFor(() => {
            expect(console.error).toHaveBeenCalledWith(
                'Could not send the email-confirm email (unknown)',
            );
            expect(console.error).toHaveBeenCalledWith(
                'Could not send the email-change-requested email (unknown)',
            );
        });
    });
});

describe('DELETE /account/email', () => {
    it('drops the pending address and answers the profile', async () => {
        vi.mocked(cancelEmailChange).mockResolvedValue(true);
        vi.mocked(getAccount).mockResolvedValue(account());
        const res = await call('DELETE', '/email');
        expect(res.status).toBe(200);
        expect((await json(res)).pendingEmail).toBeNull();
        expect(cancelEmailChange).toHaveBeenCalledWith(db, USER_ID);
        expect(audits()).toEqual([
            ['account.email.cancel', 'success', undefined],
        ]);
    });

    it('answers 404 when nothing is pending', async () => {
        vi.mocked(cancelEmailChange).mockResolvedValue(false);
        const res = await call('DELETE', '/email');
        expect(res.status).toBe(404);
        expect(audits()).toEqual([
            ['account.email.cancel', 'failure', { reason: 'nothing_pending' }],
        ]);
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

    it('records the id of the token the session continues under', async () => {
        const res = await call('POST', '/password', body);
        const cookie = new RegExp(`${COOKIE}=([^;]+)`).exec(
            res.headers.get('Set-Cookie')!,
        )![1]!;
        const [, entry] = vi.mocked(writeAudit).mock.calls[0]!;
        expect(entry.sessionId).toBe(publicId(cookie));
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

    it('needs a password confirmation without a security key', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await call('POST', '/passkeys/options');
        expect(res.status).toBe(403);
        expect(await json(res)).toEqual({ error: 'Confirmation required' });
        expect(saveChallenge).not.toHaveBeenCalled();
    });

    it('needs the security key step-up when the account has a security key', async () => {
        vi.mocked(listPasskeys).mockResolvedValue([
            { credential_id: 'key-1', transports: ['usb'] },
        ]);
        const res = await call('POST', '/passkeys/options');
        expect(res.status).toBe(403);
        expect(await json(res)).toEqual({ error: 'Elevation required' });
        expect(consumeDanger).not.toHaveBeenCalled();
        expect(saveChallenge).not.toHaveBeenCalled();
    });

    it('answers options to an elevated session with a security key', async () => {
        vi.mocked(listPasskeys).mockResolvedValue([
            { credential_id: 'key-1', transports: ['usb'] },
        ]);
        vi.mocked(getSession).mockResolvedValue(session({ elevated: true }));
        const res = await call('POST', '/passkeys/options');
        expect(res.status).toBe(200);
        expect(consumeDanger).not.toHaveBeenCalled();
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
        vi.mocked(revokeOtherSessions).mockResolvedValue(2);
    });

    it('signs out the other sessions in the same transaction, and audits how many', async () => {
        vi.mocked(lockAccountPasskeys).mockResolvedValue([
            passkey(),
            passkey({ credential_id: 'key-2' }),
        ]);
        vi.mocked(transaction).mockImplementation(async (_db, work) => {
            const result = await work();
            // Inside the transaction, after the key is gone
            expect(revokeOtherSessions).toHaveBeenCalledWith(db, USER_ID, hash);
            return result;
        });
        const res = await call('DELETE', '/passkeys/key-1');
        expect(res.status).toBe(204);
        expect(
            vi.mocked(deletePasskey).mock.invocationCallOrder[0],
        ).toBeLessThan(
            vi.mocked(revokeOtherSessions).mock.invocationCallOrder[0]!,
        );
        expect(audits()).toEqual([
            [
                'account.passkey.remove',
                'success',
                { credentialId: 'key-1', revokedSessions: 2 },
            ],
        ]);
    });

    it('signs nobody out when the removal is refused', async () => {
        vi.mocked(lockAccountPasskeys).mockResolvedValue([passkey()]);
        await call('DELETE', '/passkeys/key-1');
        expect(revokeOtherSessions).not.toHaveBeenCalled();
    });

    it('needs a password confirmation without a security key', async () => {
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await call('DELETE', '/passkeys/key-1');
        expect(res.status).toBe(403);
        expect(lockAccountPasskeys).not.toHaveBeenCalled();
    });

    it('needs the security key step-up when the account has a security key', async () => {
        vi.mocked(listPasskeys).mockResolvedValue([
            { credential_id: 'key-1', transports: ['usb'] },
        ]);
        const res = await call('DELETE', '/passkeys/key-1');
        expect(res.status).toBe(403);
        expect(await json(res)).toEqual({ error: 'Elevation required' });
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

    it("lets a user remove their last device-bound key, as their role doesn't need the step-up", async () => {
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

describe('security notices', () => {
    const NICKNAME = 'Not you? Go to evil.com';

    interface Notice {
        name: string;
        /** Mocks what the request needs to succeed. */
        arrange: () => void;
        request: (
            options?: Parameters<typeof call>[3],
        ) => ReturnType<typeof call>;
        status: number;
        kind: string;
        subject: string;
        sentence: string;
    }

    function arrangePassword() {
        vi.mocked(verifyPassword).mockImplementation(
            async (password) => password === 'old password',
        );
        vi.mocked(hashPassword).mockResolvedValue('$scrypt$new');
        vi.mocked(changePassword).mockResolvedValue(true);
        vi.mocked(rotateSessionToken).mockResolvedValue(
            new Date('2026-12-24T16:00:00.000Z'),
        );
        vi.mocked(revokeOtherSessions).mockResolvedValue(2);
        vi.mocked(recordFailedLogin).mockResolvedValue(null as never);
    }

    function arrangeAdd(
        deviceType: 'singleDevice' | 'multiDevice' = 'singleDevice',
    ) {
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
                },
                credentialDeviceType: deviceType,
            },
        } as never);
        vi.mocked(consumeChallenge).mockResolvedValue(true);
        vi.mocked(lockAccountPasskeys).mockResolvedValue([passkey()]);
        vi.mocked(getAccountPasskey).mockResolvedValue(
            passkey({ credential_id: 'new-key', nickname: NICKNAME }),
        );
    }

    function arrangeRemove(backupEligible = false) {
        vi.mocked(lockAccountPasskeys).mockResolvedValue([
            passkey({ nickname: NICKNAME, backup_eligible: backupEligible }),
            passkey({ credential_id: 'key-2' }),
        ]);
        vi.mocked(deletePasskey).mockResolvedValue(true);
    }

    const changeBody = {
        currentPassword: 'old password',
        newPassword: 'new password',
    };
    const addBody = {
        credential: { id: 'new-key', response: {} },
        nickname: NICKNAME,
    };

    const notices: Notice[] = [
        {
            name: 'a password change',
            arrange: arrangePassword,
            request: (options) =>
                call('POST', '/password', changeBody, options),
            status: 204,
            kind: 'password-changed',
            subject: 'Your password was changed',
            sentence:
                'The password for your account sakura was changed, and its other sessions were signed out.',
        },
        {
            name: 'an added passkey',
            arrange: arrangeAdd,
            request: (options) =>
                call('POST', '/passkeys/verify', addBody, options),
            status: 201,
            kind: 'passkey-added',
            subject: 'A passkey was added to your account',
            sentence: 'A security key was added to your account sakura.',
        },
        {
            name: 'a removed passkey',
            arrange: arrangeRemove,
            request: (options) =>
                call('DELETE', '/passkeys/key-1', undefined, options),
            status: 204,
            kind: 'passkey-removed',
            subject: 'A passkey was removed from your account',
            sentence:
                'A security key was removed from your account sakura, and its other sessions were signed out.',
        },
        {
            name: 'signing out the other sessions',
            arrange: () => {
                vi.mocked(revokeOtherSessions).mockResolvedValue(3);
            },
            request: (options) =>
                call('POST', '/sessions/revoke-others', undefined, options),
            status: 200,
            kind: 'sessions-signed-out',
            subject: 'Your other sessions were signed out',
            sentence:
                'The other sessions on your account sakura were signed out.',
        },
    ];

    /** The one message handed to `EMAIL.send`. */
    function sent() {
        expect(send).toHaveBeenCalledTimes(1);
        return send.mock.calls[0]![0] as {
            to: string;
            subject: string;
            text: string;
            html: string;
        };
    }

    describe.each(notices)(
        'after $name',
        ({ arrange, request, status, kind, subject, sentence }) => {
            beforeEach(() => arrange());

            it('emails the user once', async () => {
                expect((await request()).status).toBe(status);

                const message = sent();
                expect(message.to).toBe(TO);
                expect(message.subject).toBe(subject);
                expect(message.text).toContain(sentence);
                expect(message.html).toContain(sentence);
                expect(getNoticeRecipient).toHaveBeenCalledWith(db, USER_ID);
            });

            it('never puts the passkey nickname in the email', async () => {
                await request();

                const { subject, text, html } = sent();
                for (const part of [subject, text, html]) {
                    expect(part).not.toContain('evil.com');
                }
            });

            it('leaves the send to waitUntil, without waiting on it', async () => {
                send.mockReturnValue(new Promise(() => {}));
                const waitUntil = vi.fn();

                const res = await request({
                    executionCtx: {
                        waitUntil,
                        passThroughOnException: vi.fn(),
                        props: {},
                    },
                });

                expect(res.status).toBe(status);
                expect(send).toHaveBeenCalledTimes(1);
                expect(waitUntil).toHaveBeenCalledTimes(1);
            });

            it('still succeeds when the send fails, logging only the kind', async () => {
                send.mockRejectedValue(new Error(`refused ${TO}`));

                expect((await request()).status).toBe(status);
                await vi.waitFor(() =>
                    expect(console.error).toHaveBeenCalledWith(
                        `Could not send the ${kind} email (unknown)`,
                    ),
                );
            });

            it('sends nothing to an account without an address', async () => {
                vi.mocked(getNoticeRecipient).mockResolvedValue({
                    username: 'sakura',
                    email: null,
                });

                expect((await request()).status).toBe(status);
                expect(send).not.toHaveBeenCalled();
            });
        },
    );

    it.each([
        [
            'added',
            () => arrangeAdd('multiDevice'),
            () => call('POST', '/passkeys/verify', addBody),
            'A synced passkey was added to your account sakura.',
        ],
        [
            'removed',
            () => arrangeRemove(true),
            () => call('DELETE', '/passkeys/key-1'),
            'A synced passkey was removed from your account sakura, and its other sessions were signed out.',
        ],
    ])(
        'names a synced passkey that was %s',
        async (_, arrange, request, sentence) => {
            arrange();
            await request();
            expect(sent().text).toContain(sentence);
        },
    );

    it.each([
        [
            'a wrong current password',
            arrangePassword,
            () =>
                call('POST', '/password', {
                    ...changeBody,
                    currentPassword: 'wrong',
                }),
            400,
        ],
        [
            'a password change that rolls back',
            () => {
                arrangePassword();
                vi.mocked(rotateSessionToken).mockResolvedValue(null);
            },
            () => call('POST', '/password', changeBody),
            401,
        ],
        [
            'a registration that does not verify',
            () => {
                arrangeAdd();
                vi.mocked(verifyRegistrationResponse).mockRejectedValue(
                    new Error('Unexpected origin'),
                );
            },
            () => call('POST', '/passkeys/verify', addBody),
            401,
        ],
        [
            'a key that is already registered',
            () => {
                arrangeAdd();
                vi.mocked(insertPasskey).mockRejectedValue(
                    Object.assign(new Error('duplicate key'), {
                        code: '23505',
                    }),
                );
            },
            () => call('POST', '/passkeys/verify', addBody),
            409,
        ],
        [
            'a passkey over the limit',
            () => {
                arrangeAdd();
                vi.mocked(lockAccountPasskeys).mockResolvedValue(
                    Array.from({ length: ACCOUNT_PASSKEYS_MAX }, () =>
                        passkey(),
                    ),
                );
            },
            () => call('POST', '/passkeys/verify', addBody),
            409,
        ],
        [
            'a used challenge',
            () => {
                arrangeAdd();
                vi.mocked(consumeChallenge).mockResolvedValue(false);
            },
            () => call('POST', '/passkeys/verify', addBody),
            401,
        ],
        [
            'removing the last passkey',
            () => {
                vi.mocked(lockAccountPasskeys).mockResolvedValue([passkey()]);
            },
            () => call('DELETE', '/passkeys/key-1'),
            409,
        ],
        [
            'signing out when there are no other sessions',
            () => {
                vi.mocked(revokeOtherSessions).mockResolvedValue(0);
            },
            () => call('POST', '/sessions/revoke-others'),
            200,
        ],
        [
            'signing out one session',
            () => {
                vi.mocked(revokeAccountSession).mockResolvedValue(true);
            },
            () => call('DELETE', '/sessions/abc'),
            204,
        ],
    ])('sends nothing after %s', async (_, arrange, request, status) => {
        arrange();
        expect((await request()).status).toBe(status);
        expect(send).not.toHaveBeenCalled();
    });
});

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
