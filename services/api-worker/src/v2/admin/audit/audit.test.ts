// Specs for the /v2/admin/audit routes' guard, validation and answers. The scope rules live in
// the SQL, which read.db.test.ts checks against real rows.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../lib/sql.ts';
import { hashToken, newSessionToken, sessionPublicId } from '../lib/tokens.ts';
import {
    findLiveSession,
    getAuditEntry,
    hasAuditReport,
    insertAuditReview,
    listAuditEntries,
    listAuditReviews,
    listReviewRecipients,
    revokeLiveSession,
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
    transaction: vi.fn(),
}));
vi.mock('./sql.ts', () => ({
    listAuditEntries: vi.fn(),
    getAuditEntry: vi.fn(),
    listAuditReviews: vi.fn(),
    hasAuditReport: vi.fn(),
    insertAuditReview: vi.fn(),
    listReviewRecipients: vi.fn(),
    findLiveSession: vi.fn(),
    revokeLiveSession: vi.fn(),
    ONE_REPORT_CONSTRAINT: 'audit_reviews_one_report',
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const SELF_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_ID = '0123456789abcdef0123456789abcdef';

const send = vi.fn();
const limit = vi.fn();
const env = {
    ADMIN_AUTH_RATE_LIMIT: { limit },
    EMAIL: { send },
    EMAIL_FROM: 'no-reply@admin.example.test',
    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGIN: ORIGIN,
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
} as unknown as Env;

let token: string;
/** The transaction's start and end and the writes made, in order. */
let steps: string[];

beforeEach(async () => {
    vi.resetAllMocks();
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(listAuditEntries).mockResolvedValue([]);
    vi.mocked(getAuditEntry).mockResolvedValue(null);
    vi.mocked(listAuditReviews).mockResolvedValue([]);
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    steps = [];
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
        steps.push(`audit ${entry.action} ${entry.result}`);
    });
    vi.mocked(hasAuditReport).mockResolvedValue(false);
    vi.mocked(insertAuditReview).mockImplementation(async (_db, review) => {
        steps.push('insert');
        return {
            id: '12',
            status: review.status,
            note: review.note,
            reviewer_id: review.reviewerId,
            reviewer_username: 'sakura',
            reviewer_display_name: 'Sakura',
            created_at: new Date('2026-12-02T09:00:00.000Z'),
        };
    });
    vi.mocked(listReviewRecipients).mockResolvedValue([]);
    vi.mocked(findLiveSession).mockResolvedValue(liveSession());
    vi.mocked(revokeLiveSession).mockImplementation(async () => {
        steps.push('revoke');
        return true;
    });
    limit.mockResolvedValue({ success: true });
    send.mockResolvedValue({ messageId: 'message-1' });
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

// region Actions
const TARGET_HASH = new Uint8Array(32).fill(7);

function liveSession(overrides: { current?: boolean; role?: Role } = {}) {
    return {
        token_hash: TARGET_HASH,
        current: false,
        role: 'user' as Role,
        ...overrides,
    };
}

type Role = SessionRow['role'];

/** Makes a write through the whole app, as the admin panel would. */
function post(
    path: string,
    body?: unknown,
    {
        cookie = token as string | null,
        ctx = undefined as
            Parameters<ReturnType<typeof createApp>['request']>[3] | undefined,
    } = {},
) {
    const headers: Record<string, string> = {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
    };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        `/v2/admin/audit${path}`,
        {
            method: 'POST',
            headers,
            ...(body !== undefined && {
                body: typeof body === 'string' ? body : JSON.stringify(body),
            }),
        },
        env,
        ctx,
    );
}

/** The audit entries written, without the request's own details. */
function written(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}

function asRole(role: Role, overrides: Partial<SessionRow> = {}) {
    vi.mocked(getSession).mockResolvedValue(session({ role, ...overrides }));
}

function expectNothingWritten() {
    expect(insertAuditReview).not.toHaveBeenCalled();
    expect(revokeLiveSession).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
}

describe('POST /audit/:id/reviews', () => {
    /** An entry the signed-in account made. */
    const own = (overrides: Partial<AuditEntryRow> = {}) =>
        row(5, { user_id: SELF_ID, ...overrides });

    beforeEach(() => {
        vi.mocked(getAuditEntry).mockResolvedValue(row(5));
    });

    it('answers 401 without a session', async () => {
        const res = await post(
            '/5/reviews',
            { status: 'flagged' },
            { cookie: null },
        );

        expect(res.status).toBe(401);
        expectNothingWritten();
    });

    it('answers 429 over the rate limit', async () => {
        limit.mockResolvedValue({ success: false });

        const res = await post('/5/reviews', { status: 'flagged' });

        expect(res.status).toBe(429);
        expectNothingWritten();
    });

    it('answers 413 to a body over the limit', async () => {
        const res = await post('/5/reviews', {
            status: 'flagged',
            note: ' '.repeat(17 * 1024),
        });

        expect(res.status).toBe(413);
        expectNothingWritten();
    });

    it.each(['abc', '0', '-1', '1.5'])(
        'answers 404 to the id %s, before reading the body',
        async (id) => {
            const res = await post(`/${id}/reviews`, 'not json');

            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ error: 'Not found' });
            expect(getAuditEntry).not.toHaveBeenCalled();
            expect(written()).toMatchObject([
                {
                    action: 'audit.review',
                    result: 'failure',
                    details: { reason: 'unknown_entry' },
                },
            ]);
        },
    );

    it.each([
        ['is not JSON', 'not json'],
        ['is an array', []],
        ['has no status', {}],
        ['has an unknown status', { status: 'dismissed' }],
        ['has an extra field', { status: 'flagged', reviewerId: OTHER_ID }],
        ['has a note that is no string', { status: 'flagged', note: 5 }],
        [
            'has a note of 1001 characters',
            { status: 'flagged', note: 'a'.repeat(1001) },
        ],
        ['has a NUL in its note', { status: 'flagged', note: 'a\0b' }],
    ])(
        'answers 400, without an entry, to a body that %s',
        async (_case, body) => {
            const res = await post('/5/reviews', body);

            expect(res.status).toBe(400);
            expect(getAuditEntry).not.toHaveBeenCalled();
            expect(writeAudit).not.toHaveBeenCalled();
            expectNothingWritten();
        },
    );

    it.each([
        ['a note as typed, trimmed', '  Seen it \n', 'Seen it'],
        ['a note of only spaces as none', '   ', null],
        ['no note', undefined, null],
        // Counted in code points, as the column counts them
        ['a note of 1000 emoji', '😀'.repeat(1000), '😀'.repeat(1000)],
    ])('stores %s', async (_case, note, stored) => {
        const res = await post('/5/reviews', { status: 'flagged', note });

        expect(res.status).toBe(201);
        expect(insertAuditReview).toHaveBeenCalledWith(db, {
            entryId: 5,
            status: 'flagged',
            note: stored,
            reviewerId: SELF_ID,
        });
    });

    it('looks the entry up in the scope of the session, and answers 404 without one', async () => {
        asRole('user');
        vi.mocked(getAuditEntry).mockResolvedValue(null);

        const res = await post('/5/reviews', { status: 'reported' });

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: 'Not found' });
        expect(getAuditEntry).toHaveBeenCalledWith(
            db,
            { userId: SELF_ID, full: false },
            5,
        );
        expect(written()).toMatchObject([
            {
                result: 'failure',
                details: { reason: 'unknown_entry', entryId: 5 },
            },
        ]);
        expectNothingWritten();
    });

    it.each([
        ['user', 'reported', 201],
        ['user', 'flagged', 403],
        ['user', 'acknowledged', 403],
        ['user', 'resolved', 403],
        ['sudoer', 'reported', 403],
        ['sudoer', 'flagged', 201],
        ['sudoer', 'acknowledged', 201],
        ['sudoer', 'resolved', 201],
        ['root', 'reported', 403],
        ['root', 'flagged', 201],
        ['root', 'acknowledged', 201],
        ['root', 'resolved', 201],
    ] as const)(
        'answers a %s setting %s on their own entry with %i',
        async (role, status, code) => {
            asRole(role);
            vi.mocked(getAuditEntry).mockResolvedValue(own());

            const res = await post('/5/reviews', { status });

            expect(res.status).toBe(code);
            if (code === 403) {
                expect(await res.json()).toEqual({ error: 'Forbidden' });
                expectNothingWritten();
                expect(written()).toMatchObject([
                    {
                        action: 'audit.review',
                        result: 'denied',
                        details: { reason: 'status_not_allowed', entryId: 5 },
                    },
                ]);
            }
        },
    );

    it.each([
        ['someone else', OTHER_ID, OTHER_ID],
        ['no account', null, undefined],
    ])(
        'answers 403 to a user reporting an entry made by %s',
        async (_case, userId, subject) => {
            asRole('user');
            vi.mocked(getAuditEntry).mockResolvedValue(
                row(5, { user_id: userId, subject_user_id: SELF_ID }),
            );

            const res = await post('/5/reviews', { status: 'reported' });

            expect(res.status).toBe(403);
            expectNothingWritten();
            expect(written()).toMatchObject([
                {
                    result: 'denied',
                    details: { reason: 'not_own_entry', entryId: 5 },
                },
            ]);
            expect(written()[0]!.subjectUserId).toBe(subject);
        },
    );

    it('answers the review, written with its entry in one transaction', async () => {
        const res = await post('/5/reviews', {
            status: 'resolved',
            note: 'private note',
        });

        expect(res.status).toBe(201);
        expect(await res.json()).toEqual({
            review: {
                id: 12,
                status: 'resolved',
                note: 'private note',
                reviewer: {
                    id: SELF_ID,
                    username: 'sakura',
                    displayName: 'Sakura',
                },
                createdAt: '2026-12-02T09:00:00.000Z',
            },
        });
        expect(steps).toEqual([
            'begin',
            'insert',
            'audit audit.review success',
            'commit',
        ]);
        const [entry] = written();
        expect(entry).toMatchObject({
            userId: SELF_ID,
            subjectUserId: OTHER_ID,
            sessionId: await sessionPublicId(await hashToken(token)),
        });
        // Never the note
        expect(entry!.details).toEqual({
            entryId: 5,
            reviewId: 12,
            status: 'resolved',
        });
    });

    it('records no subject for a review of the reviewer’s own entry', async () => {
        vi.mocked(getAuditEntry).mockResolvedValue(own());

        await post('/5/reviews', { status: 'flagged' });

        expect(written()[0]!.subjectUserId).toBeUndefined();
    });

    it('answers 409 to an entry already reported', async () => {
        asRole('user');
        vi.mocked(getAuditEntry).mockResolvedValue(own());
        vi.mocked(hasAuditReport).mockResolvedValue(true);

        const res = await post('/5/reviews', { status: 'reported' });

        expect(res.status).toBe(409);
        expectNothingWritten();
        expect(written()).toMatchObject([
            {
                result: 'failure',
                details: { reason: 'already_reported', entryId: 5 },
            },
        ]);
    });

    it('answers 409 to a report that loses a race, and emails nobody', async () => {
        asRole('user');
        vi.mocked(getAuditEntry).mockResolvedValue(own());
        vi.mocked(insertAuditReview).mockRejectedValue(
            Object.assign(new Error('duplicate'), {
                code: '23505',
                constraint: 'audit_reviews_one_report',
            }),
        );

        const res = await post('/5/reviews', { status: 'reported' });

        expect(res.status).toBe(409);
        expect(steps).toEqual([
            'begin',
            'rollback',
            'audit audit.review failure',
        ]);
        expect(send).not.toHaveBeenCalled();
    });

    it('answers 500 to any other failed insert', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(insertAuditReview).mockRejectedValue(
            Object.assign(new Error('refused'), { code: '23503' }),
        );

        const res = await post('/5/reviews', { status: 'flagged' });

        expect(res.status).toBe(500);
        vi.restoreAllMocks();
    });

    it.each(['flagged', 'acknowledged', 'resolved'])(
        'emails nobody about a %s review',
        async (status) => {
            vi.mocked(listReviewRecipients).mockResolvedValue([
                { username: 'a', email: 'a@example.test' },
            ]);

            await post('/5/reviews', { status });

            expect(listReviewRecipients).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
        },
    );

    describe('a report', () => {
        const SECRETS = {
            ip: '192.0.2.211',
            user_agent: 'SecretAgent/9.9',
            session_id: 'feedfacefeedfacefeedfacefeedface',
            details: { reason: 'secret-detail-value', nested: { a: 'deep-x' } },
        };

        beforeEach(() => {
            asRole('user');
            vi.mocked(getAuditEntry).mockResolvedValue(own(SECRETS));
            vi.mocked(listReviewRecipients).mockResolvedValue([
                { username: 'one', email: 'one@example.test' },
                { username: 'two', email: 'two@example.test' },
            ]);
        });

        const report = () =>
            post('/5/reviews', {
                status: 'reported',
                note: 'secret-note-text',
            });

        it('sends one email to each recipient, after the commit', async () => {
            vi.mocked(listReviewRecipients).mockImplementation(async () => {
                steps.push('recipients');
                return [
                    { username: 'one', email: 'one@example.test' },
                    { username: 'two', email: 'two@example.test' },
                ];
            });

            const res = await report();

            expect(res.status).toBe(201);
            expect(steps.slice(-2)).toEqual(['commit', 'recipients']);
            expect(send.mock.calls.map(([message]) => message.to)).toEqual([
                'one@example.test',
                'two@example.test',
            ]);
        });

        it('emails the action, time and link, and nothing else about the entry', async () => {
            await report();

            const [message] = send.mock.calls[0]!;
            const link = `${ORIGIN}/dashboard/audit?entry=5`;
            expect(message.text).toContain('auth.login');
            expect(message.text).toContain('Tue, 01 Dec 2026 10:00:00 GMT');
            expect(message.text).toContain(link);
            expect(message.html).toContain(`href="${link}"`);
            for (const body of [
                message.subject,
                message.text,
                message.html,
            ] as string[]) {
                for (const secret of [
                    SECRETS.ip,
                    SECRETS.user_agent,
                    SECRETS.session_id,
                    'secret-detail-value',
                    'deep-x',
                    'secret-note-text',
                ]) {
                    expect(body).not.toContain(secret);
                }
            }
        });

        it('answers 201 although a send never resolves', async () => {
            send.mockReturnValue(new Promise(() => {}));

            const res = await report();

            expect(res.status).toBe(201);
            expect(send).toHaveBeenCalledTimes(2);
        });

        it('hands the sends to waitUntil and answers before they settle', async () => {
            let finish!: () => void;
            const sending = new Promise<{ messageId: string }>((resolve) => {
                finish = () => resolve({ messageId: 'late' });
            });
            send.mockReturnValue(sending);
            const pending: Promise<unknown>[] = [];
            let settled = 0;
            const ctx = {
                waitUntil: (promise: Promise<unknown>) => {
                    pending.push(promise.then(() => settled++));
                },
                passThroughOnException: () => {},
                props: {},
            };

            const res = await post(
                '/5/reviews',
                { status: 'reported' },
                { ctx: ctx as never },
            );

            expect(res.status).toBe(201);
            expect(send).toHaveBeenCalledTimes(2);
            expect(settled).toBe(0);
            finish();
            await Promise.all(pending);
            expect(settled).toBe(pending.length);
        });

        it('still answers 201 when the recipients cannot be read', async () => {
            const log = vi.spyOn(console, 'error').mockImplementation(() => {});
            vi.mocked(listReviewRecipients).mockRejectedValue(
                new Error('gone'),
            );

            const res = await report();

            expect(res.status).toBe(201);
            expect(send).not.toHaveBeenCalled();
            expect(log).toHaveBeenCalled();
            log.mockRestore();
        });
    });
});

describe('POST /audit/:id/revoke-session', () => {
    const revoke = (path = '/5/revoke-session') => post(path);

    beforeEach(() => {
        asRole('sudoer', { elevated: true });
        vi.mocked(getAuditEntry).mockResolvedValue(row(5));
    });

    it('answers 401 without a session', async () => {
        const res = await post('/5/revoke-session', undefined, {
            cookie: null,
        });

        expect(res.status).toBe(401);
        expectNothingWritten();
    });

    it('answers 403 to a user, even elevated', async () => {
        asRole('user', { elevated: true });

        const res = await revoke();

        expect(res.status).toBe(403);
        expect(getAuditEntry).not.toHaveBeenCalled();
        expectNothingWritten();
    });

    it.each(['sudoer', 'root'] as const)(
        'asks a %s for a step-up',
        async (role) => {
            asRole(role);

            const res = await revoke();

            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({ error: 'Elevation required' });
            expect(getAuditEntry).not.toHaveBeenCalled();
            expectNothingWritten();
        },
    );

    it('answers 429 over the rate limit', async () => {
        limit.mockResolvedValue({ success: false });

        const res = await revoke();

        expect(res.status).toBe(429);
        expectNothingWritten();
    });

    /** Expects nothing signed out, and the refusal in the log. */
    async function expectRefused(
        res: Response,
        status: number,
        details: Record<string, unknown>,
        result = 'failure',
    ) {
        expect(res.status).toBe(status);
        expect(revokeLiveSession).not.toHaveBeenCalled();
        expect(written()).toMatchObject([
            { action: 'audit.revoke_session', result, details },
        ]);
    }

    it('answers 404 to a bad id', async () => {
        await expectRefused(await revoke('/abc/revoke-session'), 404, {
            reason: 'unknown_entry',
        });
        expect(getAuditEntry).not.toHaveBeenCalled();
    });

    it('answers 404 to a missing entry', async () => {
        vi.mocked(getAuditEntry).mockResolvedValue(null);

        await expectRefused(await revoke(), 404, {
            reason: 'unknown_entry',
            entryId: 5,
        });
    });

    it.each([
        ['session_id', { session_id: null }],
        ['user_id', { user_id: null }],
    ])('answers 409 to an entry with no %s', async (_case, overrides) => {
        vi.mocked(getAuditEntry).mockResolvedValue(row(5, overrides));

        await expectRefused(await revoke(), 409, {
            reason: 'no_session',
            entryId: 5,
        });
        expect(findLiveSession).not.toHaveBeenCalled();
    });

    it('looks for the live session of the entry’s account', async () => {
        await revoke();

        expect(findLiveSession).toHaveBeenCalledWith(
            db,
            OTHER_ID,
            SESSION_ID,
            15,
            await hashToken(token),
        );
    });

    it('answers 409 when no live session has the id', async () => {
        vi.mocked(findLiveSession).mockResolvedValue(null);

        const res = await revoke();

        expect(await res.clone().json()).toEqual({
            error: 'That session has ended or changed token',
        });
        await expectRefused(res, 409, { reason: 'session_ended' });
    });

    it('answers 409 to the caller’s own session', async () => {
        vi.mocked(findLiveSession).mockResolvedValue(
            liveSession({ current: true }),
        );

        await expectRefused(await revoke(), 409, {
            reason: 'current_session',
        });
    });

    it('answers 403 to a sudoer signing out root', async () => {
        vi.mocked(findLiveSession).mockResolvedValue(
            liveSession({ role: 'root' }),
        );

        await expectRefused(
            await revoke(),
            403,
            { reason: 'root_target', entryId: 5 },
            'denied',
        );
    });

    it.each([
        ['sudoer', 'user'],
        ['sudoer', 'sudoer'],
        ['root', 'sudoer'],
        ['root', 'root'],
    ] as const)('lets %s sign out a %s', async (actor, target) => {
        asRole(actor, { elevated: true });
        vi.mocked(findLiveSession).mockResolvedValue(
            liveSession({ role: target }),
        );

        const res = await revoke();

        expect(res.status).toBe(204);
        expect(revokeLiveSession).toHaveBeenCalledWith(db, TARGET_HASH);
        expect(steps).toEqual([
            'begin',
            'revoke',
            'audit audit.revoke_session success',
            'commit',
        ]);
        expect(written()[0]).toMatchObject({
            userId: SELF_ID,
            subjectUserId: OTHER_ID,
            details: { entryId: 5, sessionId: SESSION_ID },
        });
    });

    it('records no subject when the session is the caller’s account’s', async () => {
        vi.mocked(getAuditEntry).mockResolvedValue(
            row(5, { user_id: SELF_ID }),
        );

        await revoke();

        expect(written()[0]!.subjectUserId).toBeUndefined();
    });

    it('answers 409 when another request revoked it first', async () => {
        vi.mocked(revokeLiveSession).mockResolvedValue(false);

        const res = await revoke();

        expect(res.status).toBe(409);
        expect(written()).toMatchObject([
            { result: 'failure', details: { reason: 'session_ended' } },
        ]);
    });
});
// endregion
