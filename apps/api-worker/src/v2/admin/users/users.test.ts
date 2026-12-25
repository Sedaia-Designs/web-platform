// Specs for the /v2/admin/users routes: inviting, listing, resending, revoking, disabling.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import { hashPassword } from '../lib/password.ts';
import {
    createUser,
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import {
    extendTemporaryPassword,
    insertInvite,
    listUsers,
    lockTargetUser,
    revokeOpenInvite,
    revokeUserSessions,
    setUserDisabled,
    type AdminUserRow,
    type TargetUserRow,
} from './sql.ts';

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
    transaction: vi.fn(),
    writeAudit: vi.fn(),
    createUser: vi.fn(),
}));
vi.mock('./sql.ts', () => ({
    listUsers: vi.fn(),
    lockTargetUser: vi.fn(),
    insertInvite: vi.fn(),
    revokeOpenInvite: vi.fn(),
    extendTemporaryPassword: vi.fn(),
    setUserDisabled: vi.fn(),
    revokeUserSessions: vi.fn(),
}));
// scrypt is slow and memory-hard
vi.mock('../lib/password.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/password.ts')>()),
    hashPassword: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const SELF_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TARGET_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CREATED_AT = new Date('2026-12-01T10:00:00.000Z');
const EXPIRES_AT = new Date('2026-12-02T10:00:00.000Z');

const send = vi.fn();
const env = {
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGIN: ORIGIN,
    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
    ADMIN_AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
    EMAIL: { send },
    EMAIL_FROM: 'no-reply@admin.example.com',
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
} as unknown as Env;

let token: string;
/** The transaction's start and end and the writes made, in order. */
let steps: string[];
let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(async () => {
    vi.resetAllMocks();
    steps = [];
    consoleSpies = (['log', 'error', 'warn', 'info', 'debug'] as const).map(
        (method) => vi.spyOn(console, method).mockImplementation(() => {}),
    );
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(transaction).mockImplementation(async (_db, work) => {
        steps.push('begin');
        try {
            const result = await work();
            steps.push('commit');
            return result;
        } catch (error) {
            steps.push('rollback');
            throw error;
        }
    });
    vi.mocked(writeAudit).mockImplementation(async (_db, entry) => {
        steps.push(`audit ${entry.action}`);
    });
    vi.mocked(createUser).mockImplementation(async () => {
        steps.push('createUser');
        return TARGET_ID;
    });
    vi.mocked(insertInvite).mockImplementation(async () => {
        steps.push('insertInvite');
        return EXPIRES_AT;
    });
    vi.mocked(revokeOpenInvite).mockImplementation(async () => {
        steps.push('revokeOpenInvite');
        return true;
    });
    vi.mocked(extendTemporaryPassword).mockImplementation(async () => {
        steps.push('extendTemporaryPassword');
    });
    vi.mocked(setUserDisabled).mockImplementation(async () => {
        steps.push('setUserDisabled');
    });
    vi.mocked(revokeUserSessions).mockImplementation(async () => {
        steps.push('revokeUserSessions');
        return 2;
    });
    vi.mocked(lockTargetUser).mockResolvedValue(target());
    vi.mocked(listUsers).mockResolvedValue([row()]);
    vi.mocked(hashPassword).mockResolvedValue('$scrypt$unusable');
    send.mockImplementation(async () => {
        steps.push('send');
        return { messageId: 'message-1' };
    });
    ({ token } = await newSessionToken());
});

function session(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: SELF_ID,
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
        elevated_until: new Date(Date.now() + 5 * 60_000),
        elevated: true,
        ...overrides,
    };
}

function target(overrides: Partial<TargetUserRow> = {}): TargetUserRow {
    return {
        id: TARGET_ID,
        username: 'mika',
        email: 'mika@example.com',
        role: 'user',
        disabled: false,
        password_reset_required: true,
        has_passkey: false,
        ...overrides,
    };
}

function row(overrides: Partial<AdminUserRow> = {}): AdminUserRow {
    return {
        id: TARGET_ID,
        username: 'mika',
        display_name: 'Mika',
        email: 'mika@example.com',
        role: 'user',
        avatar_key: null,
        disabled: false,
        created_at: CREATED_AT,
        has_passkey: false,
        invite_state: 'open',
        invite_expires_at: EXPIRES_AT,
        ...overrides,
    };
}

const LISTED = {
    id: TARGET_ID,
    username: 'mika',
    displayName: 'Mika',
    email: 'mika@example.com',
    role: 'user',
    avatarUrl: null,
    disabled: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    hasPasskey: false,
    invite: { state: 'open', expiresAt: '2026-12-02T10:00:00.000Z' },
};

const INVITE = {
    username: 'mika',
    displayName: 'Mika',
    email: 'mika@example.com',
    role: 'user',
};

/** Calls a users route through the whole app, as the admin panel would. */
function call(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'CF-Connecting-IP': '203.0.113.7',
        'User-Agent': 'vitest',
        Cookie: `${COOKIE}=${token}`,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return createApp().request(
        `/v2/admin/users${path}`,
        {
            method,
            headers,
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        env,
    );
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

/** The token in the one email sent. */
function emailedToken(): string {
    expect(send).toHaveBeenCalledOnce();
    const { text } = send.mock.calls[0]![0] as { text: string };
    const match = /\/invite#([A-Za-z0-9_-]+)/.exec(text);
    expect(match).not.toBeNull();
    return match![1]!;
}

/** Fails when the token or its hash shows up in the audit log, console or `body`. */
function expectTokenKeptPrivate(secret: string, body: string) {
    const logged = JSON.stringify([
        vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry),
        consoleSpies.map((spy) =>
            spy.mock.calls.map((args: unknown[]) => args.map(String)),
        ),
    ]);
    const digest = createHash('sha256').update(secret).digest();
    for (const text of [logged, body]) {
        expect(text).not.toContain(secret);
        expect(text).not.toContain(digest.toString('hex'));
        expect(text).not.toContain(digest.toString('base64'));
    }
}

const WRITES = [
    ['POST', ''],
    ['POST', `/${TARGET_ID}/invite`],
    ['DELETE', `/${TARGET_ID}/invite`],
    ['POST', `/${TARGET_ID}/disable`],
    ['POST', `/${TARGET_ID}/enable`],
] as const;

function expectNothingWritten() {
    for (const write of [
        createUser,
        insertInvite,
        revokeOpenInvite,
        setUserDisabled,
        revokeUserSessions,
    ]) {
        expect(write).not.toHaveBeenCalled();
    }
    expect(send).not.toHaveBeenCalled();
}

describe('the guard', () => {
    it.each([['GET', ''] as const, ...WRITES])(
        'answers 403 to a user: %s %s',
        async (method, path) => {
            vi.mocked(getSession).mockResolvedValue(session({ role: 'user' }));

            const res = await call(method, path);

            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({ error: 'Forbidden' });
            expect(listUsers).not.toHaveBeenCalled();
            expectNothingWritten();
        },
    );

    it.each(WRITES)(
        'needs a step-up even for root: %s %s',
        async (method, path) => {
            vi.mocked(getSession).mockResolvedValue(
                session({ role: 'root', elevated: false }),
            );

            const res = await call(method, path);

            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({ error: 'Elevation required' });
            expectNothingWritten();
        },
    );
});

describe('GET /users', () => {
    it('lists the accounts without a step-up', async () => {
        vi.mocked(getSession).mockResolvedValue(session({ elevated: false }));
        vi.mocked(listUsers).mockResolvedValue([
            row(),
            row({ invite_state: 'none', invite_expires_at: null }),
        ]);

        const res = await call('GET', '');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([
            LISTED,
            { ...LISTED, invite: { state: 'none', expiresAt: null } },
        ]);
    });

    it("answers each avatar's URL on the asset CDN", async () => {
        const key = `avatars/${TARGET_ID}/0123456789abcdef0123456789abcdef.webp`;
        vi.mocked(listUsers).mockResolvedValue([row({ avatar_key: key })]);

        const res = await call('GET', '');

        expect(await res.json()).toMatchObject([
            { avatarUrl: `https://assets.sedaia-designs.org/${key}` },
        ]);
    });
});

describe('POST /users', () => {
    it('creates the account and invite, then emails the link', async () => {
        const res = await call('POST', '', {
            ...INVITE,
            displayName: '  Mika  ',
            email: '  Mika@Example.COM ',
            role: 'sudoer',
        });

        expect(res.status).toBe(201);
        const body = await res.text();
        expect(JSON.parse(body)).toEqual({ ...LISTED, emailSent: true });

        const [, user] = vi.mocked(createUser).mock.calls[0]!;
        expect(user).toMatchObject({
            username: 'mika',
            displayName: 'Mika',
            email: 'mika@example.com',
            role: 'sudoer',
            temporaryPasswordHash: '$scrypt$unusable',
        });
        expect(user.webauthnUserHandle).toHaveLength(64);

        const secret = emailedToken();
        // 32 bytes of unpadded base64url
        expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
        const [, hash, userId, inviter] =
            vi.mocked(insertInvite).mock.calls[0]!;
        expect(Buffer.from(hash)).toEqual(
            createHash('sha256').update(secret).digest(),
        );
        expect([userId, inviter]).toEqual([TARGET_ID, SELF_ID]);
        // The password is another secret, not the invite's token
        expect(hashPassword).not.toHaveBeenCalledWith(secret);
        expect(send.mock.calls[0]![0]).toMatchObject({
            to: 'mika@example.com',
        });

        expect(steps).toEqual([
            'begin',
            'createUser',
            'insertInvite',
            'audit users.invite',
            'commit',
            'send',
        ]);
        expect(audits()).toEqual([
            [
                'users.invite',
                'success',
                { userId: TARGET_ID, username: 'mika', role: 'sudoer' },
            ],
        ]);
        expectTokenKeptPrivate(secret, body);
    });

    it('keeps the account when the email fails, and audits the code', async () => {
        send.mockRejectedValue(
            Object.assign(new Error('nope'), {
                code: 'E_RATE_LIMIT_EXCEEDED',
            }),
        );

        const res = await call('POST', '', INVITE);

        expect(res.status).toBe(201);
        const body = await res.text();
        expect(JSON.parse(body)).toEqual({ ...LISTED, emailSent: false });
        expect(steps).toContain('commit');
        expect(steps).not.toContain('rollback');
        expect(audits()[1]).toEqual([
            'users.invite.email',
            'failure',
            {
                userId: TARGET_ID,
                username: 'mika',
                code: 'E_RATE_LIMIT_EXCEEDED',
            },
        ]);
        expectTokenKeptPrivate(emailedToken(), body);
    });

    it('accepts a username of lowercase letters, digits, - and _', async () => {
        const res = await call('POST', '', { ...INVITE, username: 'a_b-1' });

        expect(res.status).toBe(201);
        expect(vi.mocked(createUser).mock.calls[0]![1]).toMatchObject({
            username: 'a_b-1',
        });
    });

    it.each([
        ['an uppercase username', { username: 'Mika' }],
        ['a username with a dot', { username: 'evil.com' }],
        ['a username with a space', { username: 'mi ka' }],
        ['a username with a slash', { username: 'mi/ka' }],
        ['an empty username', { username: '  ' }],
        ['a username of 65 characters', { username: 'a'.repeat(65) }],
        ['a username with a control character', { username: 'mi\u0000ka' }],
        ['a numeric username', { username: 7 }],
        ['an empty display name', { displayName: '' }],
        ['a display name of 101 characters', { displayName: 'a'.repeat(101) }],
        ['an address with no @', { email: 'mika.example.com' }],
        ['an address with two @', { email: 'mika@@example.com' }],
        ['an address with a space', { email: 'mi ka@example.com' }],
        ['an address of 255 characters', { email: `${'a'.repeat(249)}@b.com` }],
        ['the root role', { role: 'root' }],
        ['no role', { role: undefined }],
    ])('answers 400 to %s', async (_case, fields) => {
        const res = await call('POST', '', { ...INVITE, ...fields });

        expect(res.status).toBe(400);
        expectNothingWritten();
        expect(audits()).toEqual([
            ['users.invite', 'failure', expect.any(Object)],
        ]);
    });

    it.each([
        ['username', 'users_username_key'],
        ['email', 'users_email_key'],
    ])('answers 409 to a taken %s', async (field, constraint) => {
        vi.mocked(createUser).mockRejectedValue(
            Object.assign(new Error('duplicate'), {
                code: '23505',
                constraint,
            }),
        );

        const res = await call('POST', '', INVITE);

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            error: `That ${field} is already taken`,
        });
        expect(steps).toContain('rollback');
        expect(send).not.toHaveBeenCalled();
        expect(audits()).toEqual([
            ['users.invite', 'failure', { reason: `${field}_taken` }],
        ]);
    });

    it('writes nothing when the link cannot be built', async () => {
        const res = await createApp().request(
            '/v2/admin/users',
            {
                method: 'POST',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(INVITE),
            },
            { ...env, WEBAUTHN_ORIGIN: '' },
        );

        expect(res.status).toBe(500);
        expectNothingWritten();
    });
});

describe('POST /users/:id/invite', () => {
    it('revokes and replaces the invite in one transaction', async () => {
        const res = await call('POST', `/${TARGET_ID}/invite`);

        expect(res.status).toBe(201);
        const body = await res.text();
        expect(JSON.parse(body)).toEqual({ ...LISTED, emailSent: true });
        expect(steps).toEqual([
            'begin',
            'revokeOpenInvite',
            'insertInvite',
            'extendTemporaryPassword',
            'audit users.invite.resend',
            'commit',
            'send',
        ]);
        expect(extendTemporaryPassword).toHaveBeenCalledWith(
            db,
            TARGET_ID,
            EXPIRES_AT,
        );
        expectTokenKeptPrivate(emailedToken(), body);
    });

    it('answers emailSent false when the send fails', async () => {
        send.mockRejectedValue(new Error('nope'));

        const res = await call('POST', `/${TARGET_ID}/invite`);

        expect(res.status).toBe(201);
        expect(await res.json()).toMatchObject({ emailSent: false });
        expect(audits()[1]).toEqual([
            'users.invite.email',
            'failure',
            { userId: TARGET_ID, username: 'mika', code: 'unknown' },
        ]);
    });

    it.each([
        ['a disabled account', { disabled: true }],
        ['a set password', { password_reset_required: false }],
        ['an enrolled passkey', { has_passkey: true }],
        ['no email', { email: null }],
    ])('answers 409 for %s', async (_case, overrides) => {
        vi.mocked(lockTargetUser).mockResolvedValue(target(overrides));

        const res = await call('POST', `/${TARGET_ID}/invite`);

        expect(res.status).toBe(409);
        expectNothingWritten();
    });
});

describe('DELETE /users/:id/invite', () => {
    it('revokes the open invite', async () => {
        const res = await call('DELETE', `/${TARGET_ID}/invite`);

        expect(res.status).toBe(204);
        expect(steps).toEqual([
            'begin',
            'revokeOpenInvite',
            'audit users.invite.revoke',
            'commit',
        ]);
    });

    it('answers 404 without an open invite', async () => {
        vi.mocked(revokeOpenInvite).mockResolvedValue(false);

        const res = await call('DELETE', `/${TARGET_ID}/invite`);

        expect(res.status).toBe(404);
        expect(audits()).toEqual([
            [
                'users.invite.revoke',
                'failure',
                { reason: 'no_open_invite', userId: TARGET_ID },
            ],
        ]);
    });

    it('answers 409 for an account that is set up', async () => {
        vi.mocked(lockTargetUser).mockResolvedValue(
            target({ has_passkey: true }),
        );

        const res = await call('DELETE', `/${TARGET_ID}/invite`);

        expect(res.status).toBe(409);
        expectNothingWritten();
    });
});

describe('an unknown id', () => {
    const ACTIONS = [
        ['POST', 'invite'],
        ['DELETE', 'invite'],
        ['POST', 'disable'],
        ['POST', 'enable'],
    ] as const;

    it.each(ACTIONS)('answers 404: %s %s', async (method, action) => {
        vi.mocked(lockTargetUser).mockResolvedValue(null);

        const res = await call(method, `/${TARGET_ID}/${action}`);

        expect(res.status).toBe(404);
        expectNothingWritten();
    });

    it.each(ACTIONS)(
        'answers 404 without a query when malformed: %s %s',
        async (method, action) => {
            const res = await call(method, `/not-a-uuid/${action}`);

            expect(res.status).toBe(404);
            expect(lockTargetUser).not.toHaveBeenCalled();
            expectNothingWritten();
        },
    );
});

describe('disabling and enabling', () => {
    it.each([
        ['sudoer', 'user'],
        ['sudoer', 'sudoer'],
        ['root', 'sudoer'],
        ['root', 'user'],
    ] as const)('lets a %s disable a %s', async (actor, role) => {
        vi.mocked(getSession).mockResolvedValue(session({ role: actor }));
        vi.mocked(lockTargetUser).mockResolvedValue(target({ role }));

        const res = await call('POST', `/${TARGET_ID}/disable`);

        expect(res.status).toBe(204);
        expect(setUserDisabled).toHaveBeenCalledWith(db, TARGET_ID, true);
        expect(steps).toEqual([
            'begin',
            'setUserDisabled',
            'revokeUserSessions',
            'revokeOpenInvite',
            'audit users.disable',
            'commit',
        ]);
        expect(audits()).toEqual([
            [
                'users.disable',
                'success',
                {
                    userId: TARGET_ID,
                    username: 'mika',
                    role,
                    revokedSessions: 2,
                    revokedInvite: true,
                },
            ],
        ]);
    });

    it.each(['disable', 'enable'])(
        'never lets anyone %s root',
        async (verb) => {
            vi.mocked(lockTargetUser).mockResolvedValue(
                target({ role: 'root' }),
            );

            const res = await call('POST', `/${TARGET_ID}/${verb}`);

            expect(res.status).toBe(403);
            expectNothingWritten();
            expect(audits()).toEqual([
                [
                    `users.${verb}`,
                    'denied',
                    { reason: 'root_target', userId: TARGET_ID },
                ],
            ]);
        },
    );

    it.each([
        ['disable', 'sudoer'],
        ['enable', 'sudoer'],
        ['disable', 'root'],
    ] as const)(
        'never lets you %s your own account as %s',
        async (verb, role) => {
            vi.mocked(getSession).mockResolvedValue(session({ role }));
            vi.mocked(lockTargetUser).mockResolvedValue(
                target({ id: SELF_ID, role: 'sudoer' }),
            );

            // In capitals, which the database would still match
            const res = await call('POST', `/${SELF_ID.toUpperCase()}/${verb}`);

            expect(res.status).toBe(403);
            expectNothingWritten();
        },
    );

    it('enables without touching sessions or invites', async () => {
        vi.mocked(lockTargetUser).mockResolvedValue(target({ disabled: true }));

        const res = await call('POST', `/${TARGET_ID}/enable`);

        expect(res.status).toBe(204);
        expect(setUserDisabled).toHaveBeenCalledWith(db, TARGET_ID, false);
        expect(steps).toEqual([
            'begin',
            'setUserDisabled',
            'audit users.enable',
            'commit',
        ]);
    });
});

describe('the audit subject and session', () => {
    /** The entries written, as `[action, result, subjectUserId, sessionId]`. */
    const subjects = () =>
        vi
            .mocked(writeAudit)
            .mock.calls.map(([, entry]) => [
                entry.action,
                entry.result,
                entry.subjectUserId,
                entry.sessionId,
            ]);

    it.each([
        ['users.invite', 'POST', ''],
        ['users.invite.resend', 'POST', `/${TARGET_ID}/invite`],
        ['users.invite.revoke', 'DELETE', `/${TARGET_ID}/invite`],
        ['users.disable', 'POST', `/${TARGET_ID}/disable`],
        ['users.enable', 'POST', `/${TARGET_ID}/enable`],
    ])('records the target of %s', async (action, method, path) => {
        await call(method, path, path === '' ? INVITE : undefined);

        expect(subjects()).toEqual([
            [action, 'success', TARGET_ID, publicId(token)],
        ]);
    });

    it('records it on a failed invite email', async () => {
        send.mockRejectedValue(new Error('nope'));

        await call('POST', '', INVITE);

        expect(subjects()[1]).toEqual([
            'users.invite.email',
            'failure',
            TARGET_ID,
            publicId(token),
        ]);
    });

    it.each([
        ['POST', 'invite', { disabled: true }],
        ['DELETE', 'invite', { has_passkey: true }],
        ['POST', 'disable', { role: 'root' as const }],
    ])(
        'records it when %s %s is refused for that account',
        async (method, action, overrides) => {
            vi.mocked(lockTargetUser).mockResolvedValue(target(overrides));

            await call(method, `/${TARGET_ID}/${action}`);

            expect(subjects()).toEqual([
                [
                    expect.any(String),
                    expect.not.stringContaining('success'),
                    TARGET_ID,
                    publicId(token),
                ],
            ]);
        },
    );

    it('records none for an account no one has', async () => {
        vi.mocked(lockTargetUser).mockResolvedValue(null);

        await call('POST', `/${TARGET_ID}/disable`);

        expect(subjects()).toEqual([
            ['users.disable', 'failure', undefined, publicId(token)],
        ]);
    });

    it('records none when the target is the actor', async () => {
        vi.mocked(lockTargetUser).mockResolvedValue(target({ id: SELF_ID }));

        await call('POST', `/${SELF_ID}/disable`);

        expect(subjects()).toEqual([
            ['users.disable', 'denied', undefined, publicId(token)],
        ]);
    });
});

/** A session's public id for a cookie token, worked out as `SESSION_ID_SQL` does. */
function publicId(cookie: string): string {
    const sha256 = (value: string | Buffer) =>
        createHash('sha256').update(value).digest();
    return sha256(sha256(cookie)).toString('hex').slice(0, 32);
}
