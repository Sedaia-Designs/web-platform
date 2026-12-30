// Spec for the profile picture column against a real PostgreSQL with every migration applied, run
// as the role production's Hyperdrive uses so its grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, which it removes afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { avatarKey } from '../lib/avatars.ts';
import { getAccount, setAvatarKey } from '../lib/sql.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-avatars-${randomBytes(4).toString('hex')}`;
const CHECK_VIOLATION = '23514';
const MISSING_USER = '00000000-0000-0000-0000-000000000000';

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
         VALUES ($1, 'Avatars', 'x', 'user', $2, FALSE)
         RETURNING id`,
        [`${PREFIX}-${++users}`, randomBytes(64)],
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

describe.skipIf(!DATABASE_URL)('admin.users avatar_key', () => {
    it('starts empty', async () => {
        const id = await addUser();
        expect((await getAccount(admin as never, id))?.avatar_key).toBeNull();
    });

    it('sets, replaces and clears the key, answering the one it replaced', async () => {
        const id = await addUser();
        const first = avatarKey(id, 'image/webp');
        const second = avatarKey(id, 'image/png');

        await expect(setAvatarKey(admin as never, id, first)).resolves.toBe(
            null,
        );
        await expect(setAvatarKey(admin as never, id, second)).resolves.toBe(
            first,
        );
        expect((await getAccount(admin as never, id))?.avatar_key).toBe(second);
        await expect(setAvatarKey(admin as never, id, null)).resolves.toBe(
            second,
        );
        expect((await getAccount(admin as never, id))?.avatar_key).toBeNull();
    });

    it('answers undefined for a user that is gone', async () => {
        await expect(
            setAvatarKey(admin as never, MISSING_USER, null),
        ).resolves.toBeUndefined();
    });

    it.each([
        [
            "another account's folder",
            () => avatarKey(MISSING_USER, 'image/webp'),
        ],
        ['another folder', (id: string) => `renders/${id}/a.webp`],
        [
            'an image type it does not allow',
            (id: string) => `avatars/${id}/a.svg`,
        ],
        ['uppercase in the name', (id: string) => `avatars/${id}/Avatar.webp`],
        ['a nested path', (id: string) => `avatars/${id}/a/b.webp`],
        ['no name', (id: string) => `avatars/${id}/.webp`],
        [
            'a name over 64 characters',
            (id: string) => `avatars/${id}/${'a'.repeat(65)}.webp`,
        ],
    ])('rejects a key with %s', async (_case, key) => {
        const id = await addUser();
        await expect(
            setAvatarKey(admin as never, id, key(id)),
        ).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'users_avatar_key_format',
        });
    });
});
