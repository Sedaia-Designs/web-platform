// Spec for the cron trigger's stale session removal against a real PostgreSQL with every
// migration applied, run as the role production's Hyperdrive uses so its grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own user and sessions, which it removes afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STALE_SESSION_RETENTION_MINUTES } from '~/v2/admin/constants.ts';
import { deleteStaleSessions } from './sql.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const USERNAME = `e2e-sessions-${randomBytes(4).toString('hex')}`;

let owner: Client;
let admin: Client;
let userId: string;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

/**
 * Adds a session that began `startedMinutesAgo` and ends `endsInMinutes` from now (negative for
 * the past), revoked `revokedMinutesAgo` when given.
 *
 * @return Its token hash.
 */
async function addSession(
    startedMinutesAgo: number,
    endsInMinutes: number,
    revokedMinutesAgo: number | null = null,
): Promise<Buffer> {
    const hash = randomBytes(32);
    await owner.query(
        `INSERT INTO admin.sessions (token_hash, user_id, created_at, absolute_expires_at, revoked_at)
         VALUES ($1, $2,
                 now() - make_interval(mins => $3),
                 now() + make_interval(mins => $4),
                 CASE WHEN $5::int IS NULL THEN NULL ELSE now() - make_interval(mins => $5::int) END)`,
        [hash, userId, startedMinutesAgo, endsInMinutes, revokedMinutesAgo],
    );
    return hash;
}

async function remaining(hashes: Buffer[]): Promise<number> {
    const { rows } = await owner.query<{ count: string }>(
        'SELECT count(*) FROM admin.sessions WHERE token_hash = ANY($1)',
        [hashes],
    );
    return Number(rows[0]!.count);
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
    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required)
         VALUES ($1, 'Sessions', 'x', 'user', $2, FALSE)
         RETURNING id`,
        [USERNAME, randomBytes(64)],
    );
    userId = rows[0]!.id;
});

afterAll(async () => {
    if (!owner) return;
    // Its sessions go with it
    await owner.query('DELETE FROM admin.users WHERE username = $1', [
        USERNAME,
    ]);
    await admin.end();
    await owner.end();
});
// endregion

describe.skipIf(!DATABASE_URL)('deleteStaleSessions', () => {
    it('removes sessions that ended or were revoked over the retention period ago, and keeps the rest', async () => {
        const keep = STALE_SESSION_RETENTION_MINUTES;
        const live = await addSession(10, 60);
        const recentlyExpired = await addSession(keep, -10);
        const recentlyRevoked = await addSession(10, 60, 10);
        const longExpired = await addSession(keep * 3, -(keep + 10));
        const longRevoked = await addSession(keep * 3, 60, keep + 10);

        const deleted = await deleteStaleSessions(admin);

        expect(deleted).toBeGreaterThanOrEqual(2);
        expect(await remaining([live, recentlyExpired, recentlyRevoked])).toBe(
            3,
        );
        expect(await remaining([longExpired, longRevoked])).toBe(0);
    });
});
