// Spec for POST /v2/admin/audit/{id}/reviews and /revoke-session against a real PostgreSQL with
// every migration applied, run as the role production's Hyperdrive uses.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, sessions, entries and reviews, which it removes
// afterwards as the owner, since the API role can't delete entries or reviews. The database holds
// one root, so it signs in to the existing one when there is one.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import type {
    AdminAuditEntryResponse,
    AdminAuditListResponse,
    AdminAuditReviewResponse,
} from '@sedaia/types/api/v2/responses';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { writeAudit } from '../lib/sql.ts';
import { hashToken, newSessionToken, sessionPublicId } from '../lib/tokens.ts';
import { hasAuditReport, listReviewRecipients } from './sql.ts';

// Both pass through to the real query unless a test says otherwise
vi.mock('../lib/sql.ts', async (importOriginal) => {
    const real = await importOriginal<typeof import('../lib/sql.ts')>();
    return { ...real, writeAudit: vi.fn(real.writeAudit) };
});
vi.mock('./sql.ts', async (importOriginal) => {
    const real = await importOriginal<typeof import('./sql.ts')>();
    return { ...real, hasAuditReport: vi.fn(real.hasAuditReport) };
});

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-actions-${randomBytes(4).toString('hex')}`;
const ORIGIN = 'http://localhost:3004';

type Who = 'sudoer' | 'noEmail' | 'disabled' | 'me' | 'other' | 'root';

let owner: Client;
let admin: Client;
let env: Env;
/** Whether this run made the root account, and so removes it. */
let madeRoot = false;
const ids = {} as Record<Who, string>;
const cookies = {} as Record<Who, string>;
const hashes: Uint8Array[] = [];
const entryIds: number[] = [];
const send = vi.fn(async (_message: { to: string }) => ({
    messageId: 'message-1',
}));

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

async function addAccount(
    who: Who,
    role: 'user' | 'sudoer' | 'root',
    { email = true, disabled = false } = {},
): Promise<void> {
    const name = `${PREFIX}-${who.toLowerCase()}`;
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required, email, disabled_at)
         VALUES ($1, $2, 'x', $3, $4, FALSE, $5, CASE WHEN $6 THEN now() END)
         RETURNING id`,
        [
            name,
            `Name ${who}`,
            role,
            randomBytes(64),
            email ? `${name}@example.test` : null,
            disabled,
        ],
    );
    ids[who] = rows[0]!.id;
}

/** A live session of `who`, elevated when it can act on others. */
async function addSession(
    who: Who,
    { stage = 'authenticated' } = {},
): Promise<{ token: string; hash: Uint8Array; id: string }> {
    const { token, hash } = await newSessionToken();
    await admin.query(
        `INSERT INTO admin.sessions
             (token_hash, user_id, stage, absolute_expires_at, elevated_until)
         VALUES ($1, $2, $3, now() + interval '1 hour',
                 CASE WHEN $4 THEN now() + interval '5 minutes' END)`,
        [hash, ids[who], stage, who === 'sudoer' || who === 'root'],
    );
    hashes.push(hash);
    return { token, hash, id: await sessionPublicId(hash) };
}

async function addEntry({
    by = 'me' as Who,
    about = null as Who | null,
    sessionId = null as string | null,
} = {}): Promise<number> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.audit_log
             (user_id, username, action, result, ip, session_id, subject_user_id)
         VALUES ($1, $2, 'auth.login', 'success', '198.51.100.30', $3, $4)
         RETURNING id`,
        [ids[by], PREFIX, sessionId, about && ids[about]],
    );
    const id = Number(rows[0]!.id);
    entryIds.push(id);
    return id;
}

beforeAll(async () => {
    if (!DATABASE_URL) return;
    if (!LOCAL_HOSTS.includes(new URL(DATABASE_URL).hostname)) {
        throw new Error('TEST_DATABASE_URL must point at a local database');
    }
    owner = new Client({ connectionString: DATABASE_URL });
    await owner.connect();
    admin = new Client({ connectionString: asAdminApi(DATABASE_URL) });
    await admin.connect();
    env = {
        WEBAUTHN_RP_ID: 'localhost',
        WEBAUTHN_ORIGIN: ORIGIN,
        WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
        ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
        ADMIN_AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
        EMAIL: { send },
        EMAIL_FROM: 'no-reply@admin.example.test',
        HYPERDRIVE_ADMIN: { connectionString: asAdminApi(DATABASE_URL) },
    } as unknown as Env;

    await addAccount('sudoer', 'sudoer');
    await addAccount('noEmail', 'sudoer', { email: false });
    await addAccount('disabled', 'sudoer', { disabled: true });
    await addAccount('me', 'user');
    await addAccount('other', 'user');
    const { rows } = await admin.query<{ id: string }>(
        `SELECT id FROM admin.users WHERE role = 'root'`,
    );
    if (rows[0]) ids.root = rows[0].id;
    else {
        await addAccount('root', 'root');
        madeRoot = true;
    }
    for (const who of ['sudoer', 'me', 'other', 'root'] as const) {
        cookies[who] = (await addSession(who)).token;
    }
});

afterEach(() => {
    send.mockClear();
});

afterAll(async () => {
    if (!owner) return;
    // Entries made here, and the ones the routes wrote about them
    const mine = `SELECT id FROM admin.audit_log
                  WHERE username LIKE $1 OR (details->>'entryId') = ANY($2)`;
    const values = [`${PREFIX}%`, entryIds.map(String)];
    await owner.query(
        `DELETE FROM admin.audit_reviews WHERE entry_id IN (${mine})`,
        values,
    );
    await owner.query(
        `DELETE FROM admin.audit_log WHERE id IN (${mine})`,
        values,
    );
    await owner.query(
        'DELETE FROM admin.sessions WHERE token_hash = ANY($1::bytea[])',
        [hashes.map((hash) => Buffer.from(hash))],
    );
    // An existing root keeps its own username, so this leaves it
    await owner.query('DELETE FROM admin.users WHERE username LIKE $1', [
        `${PREFIX}-%`,
    ]);
    await admin.end();
    await owner.end();
});

function call(who: Who, path: string, body?: unknown, method = 'POST') {
    return createApp().request(
        `/v2/admin/audit${path}`,
        {
            method,
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'application/json',
                Cookie: `__Host-${SESSION_COOKIE_NAME}=${cookies[who]}`,
            },
            ...(body !== undefined && { body: JSON.stringify(body) }),
        },
        env,
    );
}

const review = (who: Who, entry: number, status: string, note?: string) =>
    call(who, `/${entry}/reviews`, { status, note });

const revoke = (who: Who, entry: number) =>
    call(who, `/${entry}/revoke-session`);

async function reviewsOf(entry: number) {
    const { rows } = await admin.query(
        `SELECT status, note, reviewer_id FROM admin.audit_reviews
         WHERE entry_id = $1 ORDER BY id`,
        [entry],
    );
    return rows;
}

/** The entries of `action` the routes wrote about `entry`. */
async function written(action: string, entry: number) {
    const { rows } = await admin.query(
        `SELECT user_id, result, subject_user_id, details FROM admin.audit_log
         WHERE action = $1 AND details->>'entryId' = $2 ORDER BY id`,
        [action, String(entry)],
    );
    return rows;
}

async function revokedAt(hash: Uint8Array): Promise<Date | null> {
    const { rows } = await admin.query<{ revoked_at: Date | null }>(
        'SELECT revoked_at FROM admin.sessions WHERE token_hash = $1',
        [hash],
    );
    return rows[0]!.revoked_at;
}
// endregion

describe.skipIf(!DATABASE_URL)('POST /v2/admin/audit/:id/reviews', () => {
    it('stores a report and its entry, and refuses a second', async () => {
        const entry = await addEntry();

        const first = await review('me', entry, 'reported', ' Not me ');
        expect(first.status).toBe(201);
        const { review: made } =
            (await first.json()) as AdminAuditReviewResponse;
        expect(made).toMatchObject({
            status: 'reported',
            note: 'Not me',
            reviewer: { id: ids.me, username: `${PREFIX}-me` },
        });
        expect((await review('me', entry, 'reported')).status).toBe(409);

        expect(await reviewsOf(entry)).toEqual([
            { status: 'reported', note: 'Not me', reviewer_id: ids.me },
        ]);
        expect(await written('audit.review', entry)).toEqual([
            {
                user_id: ids.me,
                result: 'success',
                subject_user_id: null,
                details: {
                    entryId: entry,
                    reviewId: made.id,
                    status: 'reported',
                },
            },
            {
                user_id: ids.me,
                result: 'failure',
                subject_user_id: null,
                details: { entryId: entry, reason: 'already_reported' },
            },
        ]);
    });

    it('lets one of two reports sent together through', async () => {
        const entry = await addEntry();

        const answers = await Promise.all([
            review('me', entry, 'reported'),
            review('me', entry, 'reported'),
        ]);

        expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
        expect(await reviewsOf(entry)).toHaveLength(1);
        const results = (await written('audit.review', entry)).map(
            (row) => row.result,
        );
        expect(results.sort()).toEqual(['failure', 'success']);
    });

    // As when both pass the check before either has committed
    it('answers 409 when only the database sees the first report', async () => {
        const entry = await addEntry();
        expect((await review('me', entry, 'reported')).status).toBe(201);
        vi.mocked(hasAuditReport).mockResolvedValueOnce(false);
        send.mockClear();

        const res = await review('me', entry, 'reported');

        expect(res.status).toBe(409);
        expect(await reviewsOf(entry)).toHaveLength(1);
        expect(send).not.toHaveBeenCalled();
    });

    it('stores no review when its entry cannot be written', async () => {
        const entry = await addEntry();
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(writeAudit).mockRejectedValueOnce(new Error('no log'));

        const res = await review('sudoer', entry, 'flagged');
        log.mockRestore();

        expect(res.status).toBe(500);
        expect(await reviewsOf(entry)).toEqual([]);
        expect(await written('audit.review', entry)).toEqual([]);
    });

    it('records the entry’s account as the subject of a sudoer’s review', async () => {
        const entry = await addEntry();

        expect((await review('sudoer', entry, 'resolved')).status).toBe(201);

        expect(await written('audit.review', entry)).toMatchObject([
            { user_id: ids.sudoer, subject_user_id: ids.me },
        ]);
    });

    it('refuses a user reporting an entry only about them', async () => {
        const entry = await addEntry({ by: 'sudoer', about: 'me' });

        const res = await review('me', entry, 'reported');

        expect(res.status).toBe(403);
        expect(await reviewsOf(entry)).toEqual([]);
    });

    it('answers a user another’s entry exactly as a missing one', async () => {
        const entry = await addEntry({ by: 'other' });

        const hidden = await review('me', entry, 'reported');
        const missing = await review('me', 9007199254740991, 'reported');

        expect(hidden.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(await hidden.text()).toBe(await missing.text());
        expect(await reviewsOf(entry)).toEqual([]);
    });

    it('keeps a sudoer’s flag from the entry’s user', async () => {
        const entry = await addEntry();
        await review('me', entry, 'reported');
        await review('sudoer', entry, 'flagged', 'internal');

        const res = await call('me', `/${entry}`, undefined, 'GET');
        const seen = (await res.json()) as AdminAuditEntryResponse;

        expect(seen.entry.review).toBe('reported');
        expect(seen.reviews.map(({ status }) => status)).toEqual(['reported']);
    });

    it('keeps sudoers’ reviews out of the entry’s user’s list', async () => {
        const entry = await addEntry();
        await review('sudoer', entry, 'flagged', 'internal');
        await review('sudoer', entry, 'acknowledged');
        const { rows } = await admin.query<{ id: string }>(
            `SELECT id FROM admin.audit_log
             WHERE action = 'audit.review' AND details->>'entryId' = $1
             ORDER BY id LIMIT 1`,
            [String(entry)],
        );

        const res = await call(
            'me',
            '?action=audit.&limit=100',
            undefined,
            'GET',
        );
        const seen = (await res.json()) as AdminAuditListResponse;
        const direct = await call('me', `/${rows[0]!.id}`, undefined, 'GET');

        expect(res.status).toBe(200);
        // The user's own reports from other cases are audit entries too
        expect(
            seen.entries.filter(({ details }) => details.entryId === entry),
        ).toEqual([]);
        expect(direct.status).toBe(404);
    });

    it('emails the sudoers and root with an address that are not disabled', async () => {
        const entry = await addEntry();

        await review('me', entry, 'reported');

        const sent = send.mock.calls
            .map(([message]) => message.to)
            .filter((to) => to.startsWith(PREFIX));
        expect(sent.sort()).toEqual(
            [
                `${PREFIX}-sudoer@example.test`,
                ...(madeRoot ? [`${PREFIX}-root@example.test`] : []),
            ].sort(),
        );
    });
});

describe.skipIf(!DATABASE_URL)('listReviewRecipients', () => {
    it('leaves out users, disabled accounts and ones without an email', async () => {
        const mine = (await listReviewRecipients(admin))
            .map(({ username }) => username)
            .filter((username) => username.startsWith(PREFIX));

        expect(mine.sort()).toEqual(
            [
                `${PREFIX}-sudoer`,
                ...(madeRoot ? [`${PREFIX}-root`] : []),
            ].sort(),
        );
    });
});

describe.skipIf(!DATABASE_URL)(
    'POST /v2/admin/audit/:id/revoke-session',
    () => {
        it.each(['authenticated', 'password_verified'])(
            'revokes the %s session of the entry, and no other',
            async (stage) => {
                const target = await addSession('me', { stage });
                const beside = await addSession('me');
                const entry = await addEntry({ sessionId: target.id });

                const res = await revoke('sudoer', entry);

                expect(res.status).toBe(204);
                expect(await revokedAt(target.hash)).toBeInstanceOf(Date);
                expect(await revokedAt(beside.hash)).toBeNull();
                expect(await written('audit.revoke_session', entry)).toEqual([
                    {
                        user_id: ids.sudoer,
                        result: 'success',
                        subject_user_id: ids.me,
                        details: { entryId: entry, sessionId: target.id },
                    },
                ]);
                expect((await revoke('sudoer', entry)).status).toBe(409);
            },
        );

        it.each([
            [
                'moved to a new token',
                'token_hash = sha256(token_hash)',
                // So the cleanup needs the new hash
                true,
            ],
            ['been revoked', 'revoked_at = now()', false],
            [
                'expired',
                `created_at = now() - interval '2 hours',
             absolute_expires_at = now() - interval '1 hour'`,
                false,
            ],
            [
                'gone idle',
                `last_activity_at = now() - interval '1 hour'`,
                false,
            ],
        ])(
            'answers 409 once the session has %s',
            async (_case, change, rotates) => {
                const target = await addSession('me');
                const entry = await addEntry({ sessionId: target.id });
                const { rows } = await admin.query<{ token_hash: Buffer }>(
                    `UPDATE admin.sessions SET ${change}
                 WHERE token_hash = $1 RETURNING token_hash`,
                    [target.hash],
                );
                if (rotates) hashes.push(rows[0]!.token_hash);

                const res = await revoke('sudoer', entry);

                expect(res.status).toBe(409);
                expect(await res.json()).toEqual({
                    error: 'That session has ended or changed token',
                });
            },
        );

        it('does not revoke another account’s session with the entry’s id', async () => {
            const target = await addSession('other');
            const entry = await addEntry({ by: 'me', sessionId: target.id });

            expect((await revoke('sudoer', entry)).status).toBe(409);
            expect(await revokedAt(target.hash)).toBeNull();
        });

        it('lets only root sign out a root session', async () => {
            const target = await addSession('root');
            const entry = await addEntry({ by: 'root', sessionId: target.id });

            expect((await revoke('sudoer', entry)).status).toBe(403);
            expect(await revokedAt(target.hash)).toBeNull();

            expect((await revoke('root', entry)).status).toBe(204);
            expect(await revokedAt(target.hash)).toBeInstanceOf(Date);
        });

        it('does not sign the caller out', async () => {
            const hash = await hashToken(cookies.sudoer);
            const entry = await addEntry({
                by: 'sudoer',
                sessionId: await sessionPublicId(hash),
            });

            expect((await revoke('sudoer', entry)).status).toBe(409);
            expect(await revokedAt(hash)).toBeNull();
        });
    },
);
