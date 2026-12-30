// Specs for POST /v2/admin/login/invite, accepting an emailed invite.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    createSession,
    lockInvite,
    markInviteUsed,
    revokeSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type LockedInvite,
} from '../lib/sql.ts';

// Keep requestMeta, which lives in the same module
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    createSession: vi.fn(),
    lockInvite: vi.fn(),
    markInviteUsed: vi.fn(),
    revokeSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const INVITE_ID = '22222222-2222-4222-8222-222222222222';
const IP = '203.0.113.7';
// 43 base64url characters each, as the invite email and the session cookie carry
const TOKEN = 'Ab0-_'.repeat(8) + 'xyz';
const OLD_SESSION = 'q'.repeat(43);

const env = {
    WEBAUTHN_ORIGIN: ORIGIN,
    ADMIN_AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
} as unknown as Env;

const sha256 = (value: string) =>
    new Uint8Array(createHash('sha256').update(value).digest());

/** The transaction's start and end and the writes made, in order. */
let steps: string[];
let consoleSpies: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
    vi.resetAllMocks();
    steps = [];
    consoleSpies = (['log', 'error', 'warn', 'info', 'debug'] as const).map(
        (method) => vi.spyOn(console, method).mockImplementation(() => {}),
    );
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation(async (_db, work) => {
        steps.push('begin');
        const result = await work();
        steps.push('commit');
        return result;
    });
    vi.mocked(lockInvite).mockResolvedValue(invite());
    vi.mocked(revokeSession).mockImplementation(async () => {
        steps.push('revokeSession');
        return undefined as never;
    });
    vi.mocked(markInviteUsed).mockImplementation(async () => {
        steps.push('markInviteUsed');
    });
    vi.mocked(createSession).mockImplementation(async () => {
        steps.push('createSession');
    });
    vi.mocked(writeAudit).mockImplementation(async () => {
        steps.push('audit');
    });
});

function invite(overrides: Partial<LockedInvite> = {}): LockedInvite {
    return {
        id: INVITE_ID,
        user_id: USER_ID,
        username: 'mika',
        used: false,
        revoked: false,
        expired: false,
        disabled: false,
        password_reset_required: true,
        has_passkey: false,
        ...overrides,
    };
}

function accept(
    body: unknown = { token: TOKEN },
    { cookie, raw }: { cookie?: string; raw?: string } = {},
) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        'CF-Connecting-IP': IP,
        'User-Agent': 'vitest',
    };
    if (cookie) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        '/v2/admin/login/invite',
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

/** Everything the audit and console were given, plus the response, as one string. */
async function outputs(res: Response): Promise<string> {
    return JSON.stringify([
        vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry),
        consoleSpies.map((spy) => spy.mock.calls),
        [...res.headers],
        await res.clone().text(),
    ]);
}

/** Neither the token nor its hash, in any of the ways it might be written out. */
function expectNoToken(text: string): void {
    const hash = Buffer.from(sha256(TOKEN));
    for (const secret of [
        TOKEN,
        hash.toString('hex'),
        hash.toString('base64'),
        hash.toString('base64url'),
        JSON.stringify([...hash]),
    ]) {
        expect(text).not.toContain(secret);
    }
}

describe('POST /login/invite', () => {
    describe('a good invite', () => {
        it('answers the next step and username with a pre-login cookie', async () => {
            const before = Date.now();
            const res = await accept();

            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({
                next: 'password-reset',
                username: 'mika',
            });
            const token = cookieToken(res)!;
            expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(token).not.toBe(TOKEN);
            expect(createSession).toHaveBeenCalledExactlyOnceWith(
                db,
                sha256(token),
                USER_ID,
                IP,
                'vitest',
            );
            // Five minutes, to the cookie's whole seconds
            const expires = Date.parse(
                res.headers.get('Set-Cookie')!.match(/Expires=([^;]+)/)![1]!,
            );
            expect(expires - before).toBeGreaterThan(5 * 60_000 - 2000);
            expect(expires - before).toBeLessThan(5 * 60_000 + 2000);
        });

        it("looks up the token's hash and uses the invite up", async () => {
            await accept();

            expect(lockInvite).toHaveBeenCalledExactlyOnceWith(
                db,
                sha256(TOKEN),
            );
            expect(markInviteUsed).toHaveBeenCalledExactlyOnceWith(
                db,
                INVITE_ID,
            );
            expect(steps).toEqual([
                'begin',
                'markInviteUsed',
                'createSession',
                'audit',
                'commit',
            ]);
            expect(auditEntry()).toMatchObject({
                action: 'auth.invite',
                result: 'success',
                userId: USER_ID,
                username: 'mika',
                ip: IP,
                userAgent: 'vitest',
                details: { replacedSession: false },
            });
        });

        it('records the id of the session it creates', async () => {
            const res = await accept();

            expect(auditEntry().sessionId).toBe(
                createHash('sha256')
                    .update(sha256(cookieToken(res)!))
                    .digest('hex')
                    .slice(0, 32),
            );
        });

        it('revokes the session the browser already holds', async () => {
            await accept(undefined, { cookie: OLD_SESSION });

            expect(revokeSession).toHaveBeenCalledExactlyOnceWith(
                db,
                sha256(OLD_SESSION),
            );
            expect(steps.indexOf('revokeSession')).toBeLessThan(
                steps.indexOf('commit'),
            );
            expect(auditEntry().details).toEqual({ replacedSession: true });
        });

        it('keeps the token out of the audit, console and response', async () => {
            expectNoToken(await outputs(await accept()));
        });
    });

    describe('a bad token', () => {
        it.each<[string, LockedInvite | null, string, string]>([
            ['unknown', null, 'failure', 'unknown_token'],
            ['used', invite({ used: true }), 'denied', 'used'],
            ['revoked', invite({ revoked: true }), 'denied', 'revoked'],
            ['expired', invite({ expired: true }), 'denied', 'expired'],
            ['disabled', invite({ disabled: true }), 'denied', 'disabled'],
            [
                'reset',
                invite({ password_reset_required: false }),
                'denied',
                'account_set_up',
            ],
            [
                'enrolled',
                invite({ has_passkey: true }),
                'denied',
                'account_set_up',
            ],
        ])(
            'answers the same 401 for an %s invite',
            async (_, found, result, reason) => {
                vi.mocked(lockInvite).mockResolvedValue(found);

                const res = await accept(undefined, { cookie: OLD_SESSION });

                expect(res.status).toBe(401);
                expectNoToken(await outputs(res));
                expect(await res.json()).toEqual({ error: 'Invalid attempt' });
                expect(res.headers.get('Set-Cookie')).toBeNull();
                expect(markInviteUsed).not.toHaveBeenCalled();
                expect(createSession).not.toHaveBeenCalled();
                expect(revokeSession).not.toHaveBeenCalled();
                expect(auditEntry()).toMatchObject({
                    action: 'auth.invite',
                    result,
                    userId: found ? USER_ID : null,
                    details: { reason },
                });
            },
        );

        it.each<[string, { body?: unknown; raw?: string }]>([
            ['invalid JSON', { raw: '{not json' }],
            ['a JSON null', { body: null }],
            ['no token', { body: {} }],
            ['a non-string token', { body: { token: 42 } }],
            ['a short token', { body: { token: 'a'.repeat(42) } }],
            ['a long token', { body: { token: 'a'.repeat(44) } }],
            ['a token outside base64url', { body: { token: '+'.repeat(43) } }],
        ])(
            'answers the same 401 to %s, without a lookup',
            async (_, { body, raw }) => {
                const res = await accept(body, { raw });

                expect(res.status).toBe(401);
                expect(await res.json()).toEqual({ error: 'Invalid attempt' });
                expect(res.headers.get('Set-Cookie')).toBeNull();
                expect(lockInvite).not.toHaveBeenCalled();
                expect(auditEntry()).toMatchObject({
                    action: 'auth.invite',
                    result: 'failure',
                    details: { reason: 'malformed_request' },
                });
            },
        );

        it('answers 413 to a body over 4 KB, before the database', async () => {
            const res = await accept({ token: 'a'.repeat(5000) });

            expect(res.status).toBe(413);
            expect(useAdminDatabase).not.toHaveBeenCalled();
        });
    });

    it('is rate limited before the database', async () => {
        const res = await createApp().request(
            '/v2/admin/login/invite',
            {
                method: 'POST',
                headers: { Origin: ORIGIN },
                body: JSON.stringify({ token: TOKEN }),
            },
            {
                ...env,
                ADMIN_AUTH_RATE_LIMIT: {
                    limit: async () => ({ success: false }),
                },
            },
        );

        expect(res.status).toBe(429);
        expect(useAdminDatabase).not.toHaveBeenCalled();
    });
});
