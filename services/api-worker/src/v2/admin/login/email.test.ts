// Specs for POST /v2/admin/login/email, confirming a new email address from its emailed link.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { useAdminDatabase } from '../lib/client.ts';
import {
    finishEmailChange,
    lockEmailChange,
    transaction,
    writeAudit,
    type AuditEntry,
    type LockedEmailChange,
} from '../lib/sql.ts';

// Keep requestMeta, which lives in the same module
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    finishEmailChange: vi.fn(),
    lockEmailChange: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));

const db = { fake: 'client' };
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-4111-8111-111111111111';
// 43 base64url characters, as the confirmation link carries
const TOKEN = 'Ab0-_'.repeat(8) + 'xyz';
const OLD = 'old@example.test';
const NEW = 'new@example.test';

const send = vi.fn();
const env = {
    EMAIL: { send },
    EMAIL_FROM: 'admin@sedaia-designs.org',
    WEBAUTHN_ORIGIN: ORIGIN,
    ADMIN_AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
} as unknown as Env;

const sha256 = (value: string) =>
    new Uint8Array(createHash('sha256').update(value).digest());

beforeEach(() => {
    vi.resetAllMocks();
    for (const method of ['log', 'error', 'warn'] as const) {
        vi.spyOn(console, method).mockImplementation(() => {});
    }
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    vi.mocked(lockEmailChange).mockResolvedValue(change());
    send.mockResolvedValue({ messageId: 'message-1' });
});

function change(overrides: Partial<LockedEmailChange> = {}): LockedEmailChange {
    return {
        user_id: USER_ID,
        username: 'mika',
        email: NEW,
        old_email: OLD,
        expired: false,
        disabled: false,
        ...overrides,
    };
}

function confirm(body: unknown = { token: TOKEN }) {
    return createApp().request(
        '/v2/admin/login/email',
        {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'application/json',
                'CF-Connecting-IP': '203.0.113.7',
                'User-Agent': 'vitest',
            },
            body: JSON.stringify(body),
        },
        env,
        { waitUntil: () => {}, passThroughOnException: () => {} } as never,
    );
}

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}

describe('POST /login/email', () => {
    it('switches the account to the new address by the hash of the token, with no session', async () => {
        const res = await confirm();

        expect(res.status).toBe(204);
        expect(lockEmailChange).toHaveBeenCalledWith(db, sha256(TOKEN));
        expect(finishEmailChange).toHaveBeenCalledWith(db, USER_ID, NEW);
        expect(audits()).toMatchObject([
            {
                userId: USER_ID,
                username: 'mika',
                action: 'account.email.change',
                result: 'success',
                details: { hadEmail: true },
            },
        ]);
        expect(JSON.stringify(audits())).not.toMatch(/@|Ab0-_/);
    });

    it('tells the old address, without naming either', async () => {
        await confirm();

        await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
        const message = send.mock.calls[0]![0] as {
            to: string;
            subject: string;
            text: string;
        };
        expect(message.to).toBe(OLD);
        expect(message.subject).toBe('Your email address was changed');
        expect(`${message.subject} ${message.text}`).not.toMatch(/@/);
    });

    it('sends no notice for an account that had no address', async () => {
        vi.mocked(lockEmailChange).mockResolvedValue(
            change({ old_email: null }),
        );
        expect((await confirm()).status).toBe(204);
        expect(send).not.toHaveBeenCalled();
    });

    it.each([
        ['unknown', null, 'unknown_token', 'failure'],
        ['expired', change({ expired: true }), 'expired', 'denied'],
        ['disabled', change({ disabled: true }), 'disabled', 'denied'],
    ] as const)(
        'answers 401 for an %s change, changing nothing',
        async (_, found, reason, result) => {
            vi.mocked(lockEmailChange).mockResolvedValue(found);

            const res = await confirm();

            expect(res.status).toBe(401);
            expect(finishEmailChange).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
            expect(audits()).toMatchObject([{ result, details: { reason } }]);
        },
    );

    it.each([
        ['missing', {}],
        ['not a string', { token: 7 }],
        ['the wrong shape', { token: 'short' }],
    ])(
        'answers 401 to a token that is %s, without a lookup',
        async (_, body) => {
            expect((await confirm(body)).status).toBe(401);
            expect(lockEmailChange).not.toHaveBeenCalled();
        },
    );

    it('answers 409 when another account took the address meanwhile', async () => {
        vi.mocked(finishEmailChange).mockRejectedValue(
            Object.assign(new Error('duplicate key'), {
                code: '23505',
                constraint: 'users_email_key',
            }),
        );

        const res = await confirm();

        expect(res.status).toBe(409);
        expect(send).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { result: 'failure', details: { reason: 'email_taken' } },
        ]);
    });
});
