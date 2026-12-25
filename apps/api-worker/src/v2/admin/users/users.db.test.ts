// Spec for the user management queries against a real PostgreSQL with every migration
// applied, run as the role production's Hyperdrive uses so its grants are checked: the
// list's invite states, replacing an invite and disabling an account.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, sessions and invites, which it removes
// afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createUser, getNoticeRecipient, transaction } from '../lib/sql';
import {
    extendTemporaryPassword,
    insertInvite,
    listUsers,
    lockTargetUser,
    revokeOpenInvite,
    revokeUserSessions,
    setUserDisabled,
} from './sql';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-users-${randomBytes(4).toString('hex')}`;
const DAY_MS = 24 * 60 * 60_000;

let owner: Client;
let admin: Client;
let users = 0;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

async function addUser(): Promise<string> {
    const name = `${PREFIX}-${++users}`;
    return createUser(admin, {
        username: name,
        displayName: 'Users',
        email: `${name}@example.com`,
        role: 'user',
        temporaryPasswordHash: 'x',
        webauthnUserHandle: randomBytes(64),
    });
}

/** Stores an invite with set times, which `insertInvite` can't. */
async function addInvite(
    userId: string,
    createdAt: string,
    expiresAt: string,
    { usedAt = null as string | null, revokedAt = null as string | null } = {},
): Promise<void> {
    await admin.query(
        `INSERT INTO admin.invites
             (token_hash, user_id, created_at, expires_at, used_at, revoked_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [randomBytes(32), userId, createdAt, expiresAt, usedAt, revokedAt],
    );
}

async function addSession(userId: string): Promise<void> {
    await admin.query(
        `INSERT INTO admin.sessions (token_hash, user_id, absolute_expires_at)
         VALUES ($1, $2, now() + interval '1 hour')`,
        [randomBytes(32), userId],
    );
}

async function listed(userId: string) {
    const [row] = await listUsers(admin, userId);
    return row!;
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

// Sessions and invites go with their users.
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

describe.skipIf(!DATABASE_URL)('listUsers', () => {
    const PAST = ['2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'] as const;
    const FUTURE = ['2026-01-01T00:00:00Z', '2999-01-01T00:00:00Z'] as const;

    it('reports no invite', async () => {
        const id = await addUser();

        expect(await listed(id)).toMatchObject({
            id,
            email: `${PREFIX}-${users}@example.com`,
            role: 'user',
            disabled: false,
            has_passkey: false,
            invite_state: 'none',
            invite_expires_at: null,
        });
    });

    it.each([
        ['open', FUTURE, {}],
        ['expired', PAST, {}],
        ['used', PAST, { usedAt: '2026-01-01T01:00:00Z' }],
        ['revoked', FUTURE, { revokedAt: '2026-01-01T01:00:00Z' }],
    ])('reports an %s invite', async (state, [from, to], ended) => {
        const id = await addUser();
        await addInvite(id, from, to, ended);

        expect(await listed(id)).toMatchObject({
            invite_state: state,
            invite_expires_at: new Date(to),
        });
    });

    it('reports the latest invite, listing the account once', async () => {
        const id = await addUser();
        await addInvite(id, '2026-03-01T00:00:00Z', '2999-03-01T00:00:00Z');
        await addInvite(id, '2026-02-01T00:00:00Z', '2999-02-01T00:00:00Z', {
            revokedAt: '2026-02-01T01:00:00Z',
        });

        const rows = (await listUsers(admin)).filter((row) => row.id === id);

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            invite_state: 'open',
            invite_expires_at: new Date('2999-03-01T00:00:00Z'),
        });
    });

    it('lists by username and marks a passkey', async () => {
        const first = await addUser();
        const second = await addUser();
        await admin.query(
            `INSERT INTO admin.passkeys
                 (credential_id, user_id, public_key_cose, backup_eligible)
             VALUES ($1, $2, $3, false)`,
            [`${PREFIX}-key`, second, randomBytes(32)],
        );

        const rows = (await listUsers(admin)).filter((row) =>
            row.username.startsWith(PREFIX),
        );

        expect(rows.map((row) => [row.id, row.has_passkey])).toEqual([
            [first, false],
            [second, true],
        ]);
    });
});

describe.skipIf(!DATABASE_URL)('getNoticeRecipient', () => {
    it("reads the account's username and address", async () => {
        const id = await addUser();
        const name = `${PREFIX}-${users}`;

        expect(await getNoticeRecipient(admin, id)).toEqual({
            username: name,
            email: `${name}@example.com`,
        });
    });

    it('answers a NULL address for an account without one', async () => {
        const id = await addUser();
        await owner.query('UPDATE admin.users SET email = NULL WHERE id = $1', [
            id,
        ]);

        expect(await getNoticeRecipient(admin, id)).toEqual({
            username: `${PREFIX}-${users}`,
            email: null,
        });
    });
});

describe.skipIf(!DATABASE_URL)('replacing an invite', () => {
    it('gives the new invite and the password a day', async () => {
        const id = await addUser();
        await addInvite(id, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z');
        const before = Date.now();

        const expiresAt = await transaction(admin, async () => {
            await lockTargetUser(admin, id);
            await revokeOpenInvite(admin, id);
            const expires = await insertInvite(admin, randomBytes(32), id, id);
            await extendTemporaryPassword(admin, id, expires);
            return expires;
        });

        // Within a minute, for the difference between the two clocks
        expect(expiresAt.getTime() - before).toBeGreaterThan(DAY_MS - 60_000);
        expect(expiresAt.getTime() - before).toBeLessThan(DAY_MS + 60_000);
        const { rows } = await owner.query(
            `SELECT password_expires_at,
                    (SELECT count(*)::int FROM admin.invites
                      WHERE user_id = u.id AND revoked_at IS NULL) AS open
             FROM admin.users u WHERE id = $1`,
            [id],
        );
        // `pg` reads a timestamptz to the millisecond, so both are cut the same way
        expect(rows).toEqual([{ password_expires_at: expiresAt, open: 1 }]);
        expect(await listed(id)).toMatchObject({ invite_state: 'open' });
    });

    it('cannot add a second open invite without revoking the first', async () => {
        const id = await addUser();
        await insertInvite(admin, randomBytes(32), id, id);

        await expect(
            insertInvite(admin, randomBytes(32), id, id),
        ).rejects.toMatchObject({
            code: '23505',
            constraint: 'invites_one_open_per_user',
        });
    });

    it('reports when there is no open invite to revoke', async () => {
        const id = await addUser();

        expect(await revokeOpenInvite(admin, id)).toBe(false);
    });
});

describe.skipIf(!DATABASE_URL)('disabling an account', () => {
    it("revokes its sessions and invite, and no one else's", async () => {
        const id = await addUser();
        const other = await addUser();
        await addSession(id);
        await addSession(id);
        await addSession(other);
        await insertInvite(admin, randomBytes(32), id, other);
        await insertInvite(admin, randomBytes(32), other, id);

        const revoked = await transaction(admin, async () => {
            await setUserDisabled(admin, id, true);
            const sessions = await revokeUserSessions(admin, id);
            await revokeOpenInvite(admin, id);
            return sessions;
        });

        expect(revoked).toBe(2);
        expect(await listed(id)).toMatchObject({
            disabled: true,
            invite_state: 'revoked',
        });
        expect(await listed(other)).toMatchObject({
            disabled: false,
            invite_state: 'open',
        });
        const { rows } = await owner.query(
            `SELECT user_id, count(*)::int AS live FROM admin.sessions
             WHERE user_id = ANY($1) AND revoked_at IS NULL GROUP BY user_id`,
            [[id, other]],
        );
        expect(rows).toEqual([{ user_id: other, live: 1 }]);
    });

    it('keeps the first disabled time, and enabling clears it', async () => {
        const id = await addUser();
        const disabledAt = async () => {
            const { rows } = await owner.query<{ disabled_at: Date | null }>(
                'SELECT disabled_at FROM admin.users WHERE id = $1',
                [id],
            );
            return rows[0]!.disabled_at;
        };
        await setUserDisabled(admin, id, true);
        const first = await disabledAt();

        await setUserDisabled(admin, id, true);
        expect(await disabledAt()).toEqual(first);

        await setUserDisabled(admin, id, false);
        expect(await disabledAt()).toBeNull();
    });
});
