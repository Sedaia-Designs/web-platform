// Spec for the sign-in lockout's counting window against a real PostgreSQL with every migration
// applied, run as the role production's Hyperdrive uses so its grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, which it removes afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
    LOCKOUT_DURATION_MINUTES,
    MAX_FAILED_LOGIN_ATTEMPTS,
    MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES,
} from '~/v2/admin/constants.ts';
import { recordFailedLogin, resetFailedLogins } from '../lib/sql.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-lockout-${randomBytes(4).toString('hex')}`;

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
         VALUES ($1, 'Lockout', 'x', 'user', $2, FALSE)
         RETURNING id`,
        [`${PREFIX}-${++users}`, randomBytes(64)],
    );
    return rows[0]!.id;
}

function fail(userId: string) {
    return recordFailedLogin(
        admin,
        userId,
        MAX_FAILED_LOGIN_ATTEMPTS,
        LOCKOUT_DURATION_MINUTES,
        MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES,
    );
}

/** Moves the user's last failure, and any lock, `minutes` into the past. */
async function age(userId: string, minutes: number): Promise<void> {
    await owner.query(
        `UPDATE admin.users
         SET last_failed_at = last_failed_at - make_interval(mins => $2),
             locked_until = locked_until - make_interval(mins => $2)
         WHERE id = $1`,
        [userId, minutes],
    );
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

describe.skipIf(!DATABASE_URL)('recordFailedLogin', () => {
    it('locks after the maximum failures within the window', async () => {
        const id = await addUser();

        for (let i = 1; i < MAX_FAILED_LOGIN_ATTEMPTS; i++) {
            expect(await fail(id)).toEqual({
                failed_attempts: i,
                locked_until: null,
            });
        }
        const last = await fail(id);

        expect(last?.failed_attempts).toBe(MAX_FAILED_LOGIN_ATTEMPTS);
        expect(last?.locked_until).toBeInstanceOf(Date);
    });

    it('starts the count again after a failure older than the window', async () => {
        const id = await addUser();
        for (let i = 1; i < MAX_FAILED_LOGIN_ATTEMPTS; i++) await fail(id);
        await age(id, MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES);

        expect(await fail(id)).toEqual({
            failed_attempts: 1,
            locked_until: null,
        });
    });

    it('never locks for failures spaced further apart than the window', async () => {
        const id = await addUser();

        for (let i = 0; i < MAX_FAILED_LOGIN_ATTEMPTS * 2; i++) {
            const result = await fail(id);
            expect(result).toEqual({ failed_attempts: 1, locked_until: null });
            await age(id, MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES + 1);
        }
    });

    it("doesn't renew an expired lock with one wrong password", async () => {
        const id = await addUser();
        for (let i = 0; i < MAX_FAILED_LOGIN_ATTEMPTS; i++) await fail(id);
        // The lock runs out, and the attacker tries once more
        await age(id, LOCKOUT_DURATION_MINUTES);

        const result = await fail(id);
        const { rows } = await owner.query<{ locked: boolean }>(
            `SELECT locked_until > now() AS locked FROM admin.users WHERE id = $1`,
            [id],
        );

        expect(result?.failed_attempts).toBe(1);
        expect(rows[0]?.locked).toBe(false);
    });

    it('clears the count on a correct password', async () => {
        const id = await addUser();
        await fail(id);
        await fail(id);
        await resetFailedLogins(admin, id);

        expect(await fail(id)).toMatchObject({ failed_attempts: 1 });
    });
});
