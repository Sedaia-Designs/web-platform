// Spec for pending email changes (admin.email_changes) and their queries against a real
// PostgreSQL with every migration applied, run as the role production's Hyperdrive uses so its
// grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, which it removes afterwards with their changes.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
    cancelEmailChange,
    deleteExpiredEmailChanges,
    emailTaken,
    finishEmailChange,
    getAccount,
    lockEmailChange,
    startEmailChange,
} from '../lib/sql.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-email-${randomBytes(4).toString('hex')}`;
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';

let owner: Client;
let admin: Client;
let users = 0;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

function address(name: string): string {
    return `${PREFIX}-${name}@example.com`;
}

async function addUser(email: string | null = null): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required, email)
         VALUES ($1, 'Email', 'x', 'user', $2, FALSE, $3)
         RETURNING id`,
        [`${PREFIX}-${++users}`, randomBytes(64), email],
    );
    return rows[0]!.id;
}

/** Runs `work` in a transaction on the API role's client, as the routes do. */
async function inTransaction<T>(work: () => Promise<T>): Promise<T> {
    await admin.query('BEGIN');
    try {
        const result = await work();
        await admin.query('COMMIT');
        return result;
    } catch (error) {
        await admin.query('ROLLBACK');
        throw error;
    }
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

// Changes go with their users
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

describe.skipIf(!DATABASE_URL)('pending email changes', () => {
    it('keeps the old address and shows the pending one on the profile', async () => {
        const id = await addUser(address('old'));

        const expires = await startEmailChange(
            admin,
            id,
            address('new'),
            randomBytes(32),
            60,
        );
        const row = await getAccount(admin, id);

        expect(row).toMatchObject({
            email: address('old'),
            pending_email: address('new'),
            pending_email_expires_at: expires,
        });
        expect(expires.getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
    });

    it('replaces a pending change with the next one', async () => {
        const id = await addUser();
        const first = randomBytes(32);
        await startEmailChange(admin, id, address('first'), first, 60);
        await startEmailChange(
            admin,
            id,
            address('second'),
            randomBytes(32),
            60,
        );

        expect((await getAccount(admin, id))?.pending_email).toBe(
            address('second'),
        );
        expect(await lockEmailChange(admin, first)).toBeNull();
    });

    it('confirms by token hash, switching the address and dropping the change', async () => {
        const id = await addUser(address('before'));
        const hash = randomBytes(32);
        await startEmailChange(admin, id, address('after'), hash, 60);

        const found = await inTransaction(async () => {
            const locked = await lockEmailChange(admin, hash);
            await finishEmailChange(admin, id, locked!.email);
            return locked;
        });

        expect(found).toMatchObject({
            user_id: id,
            email: address('after'),
            old_email: address('before'),
            expired: false,
            disabled: false,
        });
        expect(await getAccount(admin, id)).toMatchObject({
            email: address('after'),
            pending_email: null,
            pending_email_expires_at: null,
        });
        expect(await lockEmailChange(admin, hash)).toBeNull();
    });

    it('marks an expired change', async () => {
        const id = await addUser();
        const hash = randomBytes(32);
        await startEmailChange(admin, id, address('late'), hash, 60);
        await owner.query(
            `UPDATE admin.email_changes
             SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
             WHERE user_id = $1`,
            [id],
        );

        const found = await inTransaction(() => lockEmailChange(admin, hash));
        expect(found?.expired).toBe(true);
        expect(await deleteExpiredEmailChanges(admin)).toBeGreaterThanOrEqual(
            1,
        );
        expect((await getAccount(admin, id))?.pending_email).toBeNull();
    });

    it('refuses to confirm an address another account took meanwhile', async () => {
        const id = await addUser();
        await startEmailChange(
            admin,
            id,
            address('wanted'),
            randomBytes(32),
            60,
        );
        await addUser(address('wanted'));

        await expect(
            inTransaction(() =>
                finishEmailChange(admin, id, address('wanted')),
            ),
        ).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: 'users_email_key',
        });
        expect(await emailTaken(admin, address('wanted'), id)).toBe(true);
    });

    it('tells whether another account has an address, not counting your own', async () => {
        const id = await addUser(address('mine'));

        expect(await emailTaken(admin, address('mine'), id)).toBe(false);
        expect(await emailTaken(admin, address('nobody'), id)).toBe(false);
    });

    it('cancels a pending change', async () => {
        const id = await addUser();
        await startEmailChange(admin, id, address('gone'), randomBytes(32), 60);

        expect(await cancelEmailChange(admin, id)).toBe(true);
        expect(await cancelEmailChange(admin, id)).toBe(false);
    });

    it('rejects an address the users table would', async () => {
        const id = await addUser();

        await expect(
            startEmailChange(
                admin,
                id,
                'Upper@Example.com',
                randomBytes(32),
                60,
            ),
        ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    });
});
