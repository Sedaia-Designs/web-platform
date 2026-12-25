// Specs for the /v2/admin/audit routes' guard, validation and answers. The scope rules live in
// the SQL, which read.db.test.ts checks against real rows.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    getSession,
    touchSession,
    writeAudit,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import {
    getAuditEntry,
    listAuditEntries,
    listAuditReviews,
    type AuditEntryRow,
} from './sql.ts';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    revokeSession: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('./sql.ts', () => ({
    listAuditEntries: vi.fn(),
    getAuditEntry: vi.fn(),
    listAuditReviews: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const SELF_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_ID = '0123456789abcdef0123456789abcdef';

const env = {
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGIN: ORIGIN,
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
} as unknown as Env;

let token: string;

beforeEach(async () => {
    vi.resetAllMocks();
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(listAuditEntries).mockResolvedValue([]);
    vi.mocked(getAuditEntry).mockResolvedValue(null);
    vi.mocked(listAuditReviews).mockResolvedValue([]);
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
        elevated_until: null,
        elevated: false,
        ...overrides,
    };
}

function row(id: number, overrides: Partial<AuditEntryRow> = {}) {
    return {
        id: String(id),
        occurred_at: new Date('2026-12-01T10:00:00.000Z'),
        user_id: OTHER_ID,
        actor_username: 'mika',
        actor_display_name: 'Mika',
        actor_avatar_key: null,
        username: 'mika',
        action: 'auth.login',
        result: 'success',
        ip: '203.0.113.7',
        user_agent: 'vitest',
        session_id: SESSION_ID,
        api_key_id: null,
        subject_user_id: null,
        subject_username: null,
        subject_display_name: null,
        details: { reason: 'x' },
        review: null,
        ...overrides,
    } satisfies AuditEntryRow;
}

/** Calls an audit route through the whole app, as the admin panel would. */
function call(path: string, cookie: string | null = token) {
    const headers: Record<string, string> = { Origin: ORIGIN };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(`/v2/admin/audit${path}`, { headers }, env);
}

function expectNothingRead() {
    expect(listAuditEntries).not.toHaveBeenCalled();
    expect(getAuditEntry).not.toHaveBeenCalled();
    expect(listAuditReviews).not.toHaveBeenCalled();
}

describe('the guard', () => {
    it.each(['', '/1'])('answers 401 without a session: %s', async (path) => {
        const res = await call(path, null);

        expect(res.status).toBe(401);
        expectNothingRead();
    });

    it('answers 401 to a session that only passed the password', async () => {
        vi.mocked(getSession).mockResolvedValue(
            session({ stage: 'password_verified' }),
        );

        const res = await call('');

        expect(res.status).toBe(401);
        expectNothingRead();
    });

    it.each([
        ['root', true],
        ['sudoer', true],
        ['user', false],
    ] as const)(
        'takes the scope of a %s from the session',
        async (role, full) => {
            vi.mocked(getSession).mockResolvedValue(session({ role }));

            await call('');
            await call('/5');

            const viewer = { userId: SELF_ID, full };
            expect(vi.mocked(listAuditEntries).mock.calls[0]![1]).toEqual(
                viewer,
            );
            expect(getAuditEntry).toHaveBeenCalledWith(db, viewer, 5);
        },
    );
});

describe('GET /audit', () => {
    it('asks for 51 entries with no filters by default', async () => {
        const res = await call('');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ entries: [], nextBefore: null });
        expect(listAuditEntries).toHaveBeenCalledWith(
            db,
            expect.anything(),
            { userId: undefined },
            51,
        );
    });

    it('passes every filter on', async () => {
        const res = await call(
            `?user=${OTHER_ID}&action=api_key.&result=denied` +
                '&from=2026-12-01T00:00:00Z&to=2026-12-02T01:00:00%2B01:00' +
                '&ip=2001:db8::1&review=none&before=90&limit=100',
        );

        expect(res.status).toBe(200);
        expect(listAuditEntries).toHaveBeenCalledWith(
            db,
            expect.anything(),
            {
                userId: OTHER_ID,
                action: 'api_key.',
                result: 'denied',
                from: new Date('2026-12-01T00:00:00.000Z'),
                to: new Date('2026-12-02T00:00:00.000Z'),
                ip: '2001:db8::1',
                review: 'none',
                before: 90,
            },
            101,
        );
    });

    it('answers entries, with the next page when there is one', async () => {
        vi.mocked(listAuditEntries).mockResolvedValue([
            row(9, {
                actor_avatar_key: 'avatars/a/b.webp',
                subject_user_id: SELF_ID,
                subject_username: 'sakura',
                subject_display_name: 'Sakura',
                review: 'resolved',
            }),
            row(7, {
                user_id: null,
                actor_username: null,
                actor_display_name: null,
            }),
            row(4),
        ]);

        const res = await call('?limit=2');

        const entry = {
            id: 9,
            occurredAt: '2026-12-01T10:00:00.000Z',
            actor: {
                id: OTHER_ID,
                username: 'mika',
                displayName: 'Mika',
                avatarUrl: 'https://assets.sedaia-designs.org/avatars/a/b.webp',
            },
            username: 'mika',
            action: 'auth.login',
            result: 'success',
            ip: '203.0.113.7',
            userAgent: 'vitest',
            sessionId: SESSION_ID,
            apiKeyId: null,
            subject: {
                id: SELF_ID,
                username: 'sakura',
                displayName: 'Sakura',
            },
            details: { reason: 'x' },
            review: 'resolved',
        };
        expect(await res.json()).toEqual({
            entries: [
                entry,
                {
                    ...entry,
                    id: 7,
                    actor: null,
                    subject: null,
                    review: null,
                },
            ],
            nextBefore: 7,
        });
    });

    it('answers no next page for a page that is exactly full', async () => {
        vi.mocked(listAuditEntries).mockResolvedValue([row(9), row(7)]);

        const res = await call('?limit=2');

        expect(await res.json()).toMatchObject({ nextBefore: null });
    });

    it.each([
        'user=mika',
        'action=auth',
        'action=Auth.login',
        'action=auth.%25',
        'action=auth%25.',
        'action=.',
        'result=ok',
        'from=yesterday',
        'from=2026-12-01',
        'to=2026-13-01T00:00:00Z',
        'ip=203.0.113.999',
        'ip=203.0.113.0/24',
        'review=open',
        'before=0',
        'before=-1',
        'before=1.5',
        'before=99999999999999999999',
        'limit=0',
        'limit=101',
        'limit=ten',
        'limit=',
        'full=true',
    ])('answers 400 to %s', async (query) => {
        const res = await call(`?${query}`);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: expect.any(String) });
        expectNothingRead();
    });

    it.each([1, 100])('accepts a limit of %i', async (limit) => {
        const res = await call(`?limit=${limit}`);

        expect(res.status).toBe(200);
        expect(vi.mocked(listAuditEntries).mock.calls[0]![3]).toBe(limit + 1);
    });

    it.each([`user=${SELF_ID}`, `user=${OTHER_ID}`, 'ip=203.0.113.7'])(
        'refuses a user who passes %s',
        async (query) => {
            vi.mocked(getSession).mockResolvedValue(session({ role: 'user' }));

            const res = await call(`?${query}`);

            expect(res.status).toBe(400);
            expectNothingRead();
        },
    );
});

describe('GET /audit/:id', () => {
    it('answers the entry and its reviews', async () => {
        vi.mocked(getAuditEntry).mockResolvedValue(row(5));
        vi.mocked(listAuditReviews).mockResolvedValue([
            {
                id: '3',
                status: 'reported',
                note: 'Not me',
                reviewer_id: SELF_ID,
                reviewer_username: 'sakura',
                reviewer_display_name: 'Sakura',
                created_at: new Date('2026-12-01T11:00:00.000Z'),
            },
            {
                id: '4',
                status: 'resolved',
                note: null,
                reviewer_id: null,
                reviewer_username: null,
                reviewer_display_name: null,
                created_at: new Date('2026-12-01T12:00:00.000Z'),
            },
        ]);

        const res = await call('/5');

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
            entry: { id: 5 },
            reviews: [
                {
                    id: 3,
                    status: 'reported',
                    note: 'Not me',
                    reviewer: {
                        id: SELF_ID,
                        username: 'sakura',
                        displayName: 'Sakura',
                    },
                    createdAt: '2026-12-01T11:00:00.000Z',
                },
                { id: 4, status: 'resolved', note: null, reviewer: null },
            ],
        });
    });

    it('answers 404 for no entry, without reading reviews', async () => {
        const res = await call('/5');

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: 'Not found' });
        expect(listAuditReviews).not.toHaveBeenCalled();
        expect(writeAudit).not.toHaveBeenCalled();
        expect(touchSession).not.toHaveBeenCalled();
    });

    it.each(['abc', '0', '-1', '1.5', '1e3', '99999999999999999999'])(
        'answers the same 404 without a query to the id %s',
        async (id) => {
            const res = await call(`/${id}`);

            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ error: 'Not found' });
            expectNothingRead();
        },
    );
});
