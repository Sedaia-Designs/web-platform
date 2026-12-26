// Spec for the audit log's session and subject columns, admin.audit_reviews and the log's
// retention (admin.prune_audit_log) against a real
// PostgreSQL with every migration applied, run as the role production's Hyperdrive uses so its
// grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, entries and reviews, which it removes
// afterwards as the owner, since the API role can't delete entries or reviews.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { pruneAuditLog } from './sql.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const suffix = randomBytes(4).toString('hex');
const PREFIX = `e2e-audit-${suffix}`;

const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const INVALID_TEXT_REPRESENTATION = '22P02';
const INSUFFICIENT_PRIVILEGE = '42501';

const SESSION_ID = '0123456789abcdef0123456789abcdef';

let owner: Client;
let admin: Client;
let users = 0;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

async function addUser(): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required)
         VALUES ($1, 'Audit', 'x', 'user', $2, FALSE)
         RETURNING id`,
        [`${PREFIX}-${++users}`, randomBytes(64)],
    );
    return rows[0]!.id;
}

/** An entry under this run's username, which is how the cleanup finds it. */
async function addEntry({
    userId = null as string | null,
    sessionId = null as string | null,
    subjectUserId = null as string | null,
} = {}): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.audit_log
             (user_id, username, action, result, session_id, subject_user_id)
         VALUES ($1, $2, 'users.disable', 'success', $3, $4)
         RETURNING id`,
        [userId, PREFIX, sessionId, subjectUserId],
    );
    return rows[0]!.id;
}

async function addReview(
    entryId: string,
    {
        status = 'flagged',
        note = null as string | null,
        reviewerId = null as string | null,
    } = {},
): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.audit_reviews (entry_id, status, note, reviewer_id)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [entryId, status, note, reviewerId],
    );
    return rows[0]!.id;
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
});

afterEach(async () => {
    if (!owner) return;
    await owner.query(
        `DELETE FROM admin.audit_reviews
         WHERE entry_id IN (SELECT id FROM admin.audit_log WHERE username = $1)`,
        [PREFIX],
    );
    await owner.query('DELETE FROM admin.audit_log WHERE username = $1', [
        PREFIX,
    ]);
    await owner.query('DELETE FROM admin.users WHERE username LIKE $1', [
        `${PREFIX}-%`,
    ]);
});

afterAll(async () => {
    if (!owner) return;
    await admin.end();
    await owner.end();
});
// endregion

describe.skipIf(!DATABASE_URL)('admin.audit_log session and subject', () => {
    it('stores the session id and the subject', async () => {
        const subjectUserId = await addUser();
        const id = await addEntry({ sessionId: SESSION_ID, subjectUserId });

        const { rows } = await admin.query(
            'SELECT session_id, subject_user_id FROM admin.audit_log WHERE id = $1',
            [id],
        );
        expect(rows).toEqual([
            { session_id: SESSION_ID, subject_user_id: subjectUserId },
        ]);
    });

    it.each([
        ['has uppercase digits', SESSION_ID.toUpperCase()],
        ['is 31 characters', 'a'.repeat(31)],
        ['is 33 characters', 'a'.repeat(33)],
        ['is not hex', 'g'.repeat(32)],
    ])('rejects a session id that %s', async (_case, sessionId) => {
        await expect(addEntry({ sessionId })).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'audit_log_session_id_check',
        });
    });

    it('rejects a subject that is not a user', async () => {
        await expect(
            addEntry({ subjectUserId: '00000000-0000-0000-0000-000000000000' }),
        ).rejects.toMatchObject({
            code: FOREIGN_KEY_VIOLATION,
            constraint: 'audit_log_subject_user_id_fkey',
        });
    });

    it('keeps an entry when its subject is removed', async () => {
        const subjectUserId = await addUser();
        const id = await addEntry({ subjectUserId });

        await admin.query('DELETE FROM admin.users WHERE id = $1', [
            subjectUserId,
        ]);

        const { rows } = await admin.query(
            'SELECT subject_user_id FROM admin.audit_log WHERE id = $1',
            [id],
        );
        expect(rows).toEqual([{ subject_user_id: null }]);
    });
});

describe.skipIf(!DATABASE_URL)('admin.audit_reviews', () => {
    it.each(['reported', 'flagged', 'acknowledged', 'resolved'])(
        'stores a %s review',
        async (status) => {
            const reviewerId = await addUser();
            const entryId = await addEntry();
            const id = await addReview(entryId, {
                status,
                note: 'Checked',
                reviewerId,
            });

            const { rows } = await admin.query(
                `SELECT entry_id, status, note, reviewer_id, created_at
                 FROM admin.audit_reviews WHERE id = $1`,
                [id],
            );
            expect(rows).toEqual([
                {
                    entry_id: entryId,
                    status,
                    note: 'Checked',
                    reviewer_id: reviewerId,
                    created_at: expect.any(Date),
                },
            ]);
        },
    );

    it.each([
        ['UPDATE', `UPDATE admin.audit_reviews SET note = 'x' WHERE id = $1`],
        ['DELETE', 'DELETE FROM admin.audit_reviews WHERE id = $1'],
    ])('refuses %s', async (_verb, sql) => {
        const id = await addReview(await addEntry());

        await expect(admin.query(sql, [id])).rejects.toMatchObject({
            code: INSUFFICIENT_PRIVILEGE,
        });
    });

    it.each([
        ['is empty', ''],
        ['is only spaces', '   '],
        ['is 1001 characters', 'a'.repeat(1001)],
    ])('rejects a note that %s', async (_case, note) => {
        const entryId = await addEntry();

        await expect(addReview(entryId, { note })).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'audit_reviews_note_check',
        });
    });

    it.each([
        ['of 1000 characters', 'a'.repeat(1000)],
        ['that is NULL', null],
    ])('accepts a note %s', async (_case, note) => {
        const entryId = await addEntry();

        await expect(addReview(entryId, { note })).resolves.toEqual(
            expect.any(String),
        );
    });

    it('refuses a second report of an entry', async () => {
        const entryId = await addEntry();
        await addReview(entryId, { status: 'reported' });

        await expect(
            addReview(entryId, { status: 'reported' }),
        ).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: 'audit_reviews_one_report',
        });
    });

    it('takes any number of other reviews beside a report', async () => {
        const entryId = await addEntry();
        await addReview(entryId, { status: 'reported' });

        for (const status of [
            'flagged',
            'flagged',
            'acknowledged',
            'acknowledged',
            'resolved',
            'resolved',
        ]) {
            await expect(addReview(entryId, { status })).resolves.toEqual(
                expect.any(String),
            );
        }
    });

    it('takes a report of each entry', async () => {
        await addReview(await addEntry(), { status: 'reported' });

        await expect(
            addReview(await addEntry(), { status: 'reported' }),
        ).resolves.toEqual(expect.any(String));
    });

    it('rejects an unknown status', async () => {
        const entryId = await addEntry();

        await expect(
            addReview(entryId, { status: 'dismissed' }),
        ).rejects.toMatchObject({ code: INVALID_TEXT_REPRESENTATION });
    });

    it('rejects an entry that does not exist', async () => {
        // Identity values start at 1, so no entry has this id.
        await expect(addReview('-1')).rejects.toMatchObject({
            code: FOREIGN_KEY_VIOLATION,
            constraint: 'audit_reviews_entry_id_fkey',
        });
    });

    it('keeps a review when its reviewer is removed', async () => {
        const reviewerId = await addUser();
        const id = await addReview(await addEntry(), { reviewerId });

        await admin.query('DELETE FROM admin.users WHERE id = $1', [
            reviewerId,
        ]);

        const { rows } = await admin.query(
            'SELECT reviewer_id FROM admin.audit_reviews WHERE id = $1',
            [id],
        );
        expect(rows).toEqual([{ reviewer_id: null }]);
    });
});

describe.skipIf(!DATABASE_URL)('admin.prune_audit_log', () => {
    /** Moves an entry `days` into the past, as only the owner can. */
    async function backdate(entryId: string, days: number): Promise<void> {
        await owner.query(
            `UPDATE admin.audit_log
             SET occurred_at = now() - make_interval(days => $2)
             WHERE id = $1`,
            [entryId, days],
        );
    }

    async function exists(entryId: string): Promise<boolean> {
        const { rows } = await owner.query(
            'SELECT 1 FROM admin.audit_log WHERE id = $1',
            [entryId],
        );
        return rows.length === 1;
    }

    it('deletes entries over a year old with their reviews, and keeps newer ones', async () => {
        const old = await addEntry();
        await backdate(old, 367);
        const review = await addReview(old);
        const recent = await addEntry();
        await backdate(recent, 360);
        const today = await addEntry();

        const deleted = await pruneAuditLog(admin, 10000);

        expect(deleted).toBeGreaterThanOrEqual(1);
        expect(await exists(old)).toBe(false);
        expect(await exists(recent)).toBe(true);
        expect(await exists(today)).toBe(true);
        const { rows } = await owner.query(
            'SELECT 1 FROM admin.audit_reviews WHERE id = $1',
            [review],
        );
        expect(rows).toEqual([]);
    });

    it('deletes at most one batch, oldest first', async () => {
        // Older than anything else the database could hold, so these are first in line
        const oldest = await addEntry();
        await backdate(oldest, 40000);
        const next = await addEntry();
        await backdate(next, 39999);

        expect(await pruneAuditLog(admin, 1)).toBe(1);
        expect(await exists(oldest)).toBe(false);
        expect(await exists(next)).toBe(true);
    });

    it.each([0, 10001, null])('refuses a batch size of %s', async (size) => {
        await expect(
            admin.query('SELECT admin.prune_audit_log($1)', [size]),
        ).rejects.toMatchObject({ code: '22023' });
    });

    it('still leaves the API role unable to delete entries directly', async () => {
        const old = await addEntry();
        await backdate(old, 400);

        await expect(
            admin.query('DELETE FROM admin.audit_log WHERE id = $1', [old]),
        ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });
});
