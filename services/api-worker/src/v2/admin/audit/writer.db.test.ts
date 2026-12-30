// Spec for what the audit writer puts in admin.audit_log's session and subject columns, against a
// real PostgreSQL with every migration applied, run as the role production's Hyperdrive uses.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own user and entry, which it removes afterwards as the
// owner, since the API role can't delete entries or reviews.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeAudit } from '../lib/sql.ts';
import { sessionPublicId } from '../lib/tokens.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-writer-${randomBytes(4).toString('hex')}`;

let owner: Client;
let admin: Client;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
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

afterAll(async () => {
    if (!DATABASE_URL) return;
    await owner.query(
        `DELETE FROM admin.audit_reviews
         WHERE entry_id IN (SELECT id FROM admin.audit_log WHERE username = $1)`,
        [PREFIX],
    );
    await owner.query(`DELETE FROM admin.audit_log WHERE username = $1`, [
        PREFIX,
    ]);
    await owner.query(`DELETE FROM admin.users WHERE username = $1`, [PREFIX]);
    await admin.end();
    await owner.end();
});
// endregion

describe.skipIf(!DATABASE_URL)('the audit writer', () => {
    it('computes the session id that SQL computes from the same hash', async () => {
        for (let i = 0; i < 20; i++) {
            const hash = new Uint8Array(randomBytes(32));
            const { rows } = await admin.query<{ id: string }>(
                `SELECT substr(encode(sha256($1::bytea), 'hex'), 1, 32) AS id`,
                [hash],
            );
            expect(await sessionPublicId(hash)).toBe(rows[0]!.id);
        }
    });

    it('stores the session id and the subject', async () => {
        const { rows: users } = await admin.query<{ id: string }>(
            `INSERT INTO admin.users
                 (username, display_name, password_hash, role, webauthn_user_handle,
                  password_reset_required)
             VALUES ($1, 'Audit', 'x', 'user', $2, FALSE)
             RETURNING id`,
            [PREFIX, randomBytes(64)],
        );
        const subjectUserId = users[0]!.id;
        const sessionId = '0123456789abcdef0123456789abcdef';

        await writeAudit(admin, {
            userId: null,
            username: PREFIX,
            action: 'users.disable',
            result: 'success',
            ip: null,
            userAgent: null,
            sessionId,
            subjectUserId,
        });

        const { rows } = await admin.query(
            `SELECT session_id, subject_user_id FROM admin.audit_log WHERE username = $1`,
            [PREFIX],
        );
        expect(rows).toEqual([
            { session_id: sessionId, subject_user_id: subjectUserId },
        ]);
    });
});
