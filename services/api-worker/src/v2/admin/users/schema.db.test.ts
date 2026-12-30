// Spec for the email and invite constraints against a real PostgreSQL with every migration
// applied, run as the role production's Hyperdrive uses so its grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users and invites, which it removes afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const suffix = randomBytes(4).toString('hex');
const PREFIX = `e2e-invites-${suffix}`;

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

/** An address no other run or seed uses. */
function address(name: string): string {
    return `${PREFIX}-${name}@example.com`;
}

async function addUser(email: string | null = null): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required, email)
         VALUES ($1, 'Invites', 'x', 'user', $2, FALSE, $3)
         RETURNING id`,
        [`${PREFIX}-${++users}`, randomBytes(64), email],
    );
    return rows[0]!.id;
}

async function addInvite(
    userId: string,
    {
        hash = randomBytes(32),
        invitedBy = null as string | null,
        createdAt = '2026-01-01T00:00:00Z',
        expiresAt = '2026-01-02T00:00:00Z',
        usedAt = null as string | null,
        revokedAt = null as string | null,
    } = {},
): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.invites
             (token_hash, user_id, invited_by, created_at, expires_at, used_at, revoked_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [hash, userId, invitedBy, createdAt, expiresAt, usedAt, revokedAt],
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

// Invites go with their users.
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

describe.skipIf(!DATABASE_URL)('admin.users email', () => {
    it.each([
        ['has an uppercase letter', 'Person@example.com'],
        ['has no @', 'person.example.com'],
        ['has nothing before the @', '@example.com'],
        ['has nothing after the @', 'person@'],
        ['has two @', 'person@@example.com'],
        ['has a space', 'a person@example.com'],
        ['is over 254 characters', `${'a'.repeat(243)}@example.com`],
    ])('rejects an address that %s', async (_case, email) => {
        await expect(addUser(email)).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'users_email_check',
        });
    });

    it('accepts an address of 254 characters', async () => {
        const email = `${PREFIX}-`.padEnd(242, 'a') + '@example.com';

        expect(email).toHaveLength(254);
        await expect(addUser(email)).resolves.toEqual(expect.any(String));
    });

    it('rejects an address another user has', async () => {
        await addUser(address('taken'));

        await expect(addUser(address('taken'))).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: 'users_email_key',
        });
    });

    it('allows several users without an address', async () => {
        const first = await addUser();
        const second = await addUser();

        const { rows } = await owner.query(
            'SELECT email FROM admin.users WHERE id = ANY($1)',
            [[first, second]],
        );
        expect(rows).toEqual([{ email: null }, { email: null }]);
    });
});

describe.skipIf(!DATABASE_URL)('admin.invites', () => {
    it.each([31, 33])('rejects a token hash of %i bytes', async (length) => {
        const userId = await addUser();

        await expect(
            addInvite(userId, { hash: randomBytes(length) }),
        ).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'invites_token_hash_check',
        });
    });

    it('rejects a token hash another invite has', async () => {
        const hash = randomBytes(32);
        await addInvite(await addUser(), { hash });
        const other = await addUser();

        await expect(addInvite(other, { hash })).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: 'invites_token_hash_key',
        });
    });

    it('rejects a second open invite for a user', async () => {
        const userId = await addUser();
        await addInvite(userId);

        await expect(addInvite(userId)).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint: 'invites_one_open_per_user',
        });
    });

    it.each(['revoked_at', 'used_at'])(
        'allows another invite once the first has %s set',
        async (column) => {
            const userId = await addUser();
            const first = await addInvite(userId);
            await admin.query(
                `UPDATE admin.invites SET ${column} = now() WHERE id = $1`,
                [first],
            );

            await expect(addInvite(userId)).resolves.toEqual(
                expect.any(String),
            );
        },
    );

    it('rejects an invite that is both used and revoked', async () => {
        const userId = await addUser();

        await expect(
            addInvite(userId, {
                usedAt: '2026-01-01T01:00:00Z',
                revokedAt: '2026-01-01T02:00:00Z',
            }),
        ).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'invites_not_used_and_revoked',
        });
    });

    it.each([
        ['when', '2026-01-01T00:00:00Z'],
        ['before', '2025-12-31T23:59:59Z'],
    ])('rejects an invite that expires %s it is made', async (_case, at) => {
        const userId = await addUser();

        await expect(
            addInvite(userId, { expiresAt: at }),
        ).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'invites_expires_after_creation',
        });
    });

    it("removes a user's invites with the user", async () => {
        const userId = await addUser();
        const id = await addInvite(userId);

        await admin.query('DELETE FROM admin.users WHERE id = $1', [userId]);

        const { rows } = await owner.query(
            'SELECT id FROM admin.invites WHERE id = $1',
            [id],
        );
        expect(rows).toEqual([]);
    });

    it('keeps an invite when its inviter is removed', async () => {
        const inviter = await addUser();
        const id = await addInvite(await addUser(), { invitedBy: inviter });

        await admin.query('DELETE FROM admin.users WHERE id = $1', [inviter]);

        const { rows } = await owner.query(
            'SELECT invited_by FROM admin.invites WHERE id = $1',
            [id],
        );
        expect(rows).toEqual([{ invited_by: null }]);
    });
});
