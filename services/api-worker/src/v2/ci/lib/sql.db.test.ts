// Spec for the CI API key queries against a real PostgreSQL with every migration and the dev
// seed applied, run as the role production's Hyperdrive uses so its grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It reads the seeded `Dev used` key without changing it, since other
// specs read its last use, and records uses on a key of its own, on a project of its own, which it
// removes afterwards. The key stays off the seeded project, whose key list other specs check.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '~/v2/admin/lib/tokens';
import { findApiKey, touchApiKey } from './sql';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];
const LOOKUP = 'devusedkey22';
const TOKEN =
    'sedaia_ci_devusedkey22_RLeDw59zayhMGzKqKVmRkiwPRiwNMgMC4EJeRPxjErs';

let owner: Client;
let admin: Client;
/** This run's own key, on its own project. */
let ownLookup: string;
let ownProjectId: string;

beforeAll(async () => {
    if (!DATABASE_URL) return;
    if (!LOCAL_HOSTS.includes(new URL(DATABASE_URL).hostname)) {
        throw new Error('TEST_DATABASE_URL must point at a local database');
    }
    owner = new Client({ connectionString: DATABASE_URL });
    await owner.connect();
    const adminUrl = new URL(DATABASE_URL);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    admin = new Client({ connectionString: adminUrl.toString() });
    await admin.connect();
    // 12 base32 characters no seed uses
    ownLookup = Array.from(
        randomBytes(12),
        (byte) => 'abcdefghijklmnopqrstuvwxyz234567'[byte % 32],
    ).join('');
    const project = await owner.query<{ id: string }>(
        `INSERT INTO release_projects (slug, name, cdn_prefix, multi_build, version_folders, file_name_template)
         VALUES ($1, 'E2E CI lookup', $2, TRUE, FALSE, '{build}.zip')
         RETURNING id`,
        [`e2e-ci-lookup-${ownLookup}`, `e2e/ci-lookup-${ownLookup}/`],
    );
    ownProjectId = project.rows[0]!.id;
    await owner.query(
        `INSERT INTO admin.api_keys (lookup, secret_hash, project_id, name, scope, expires_at)
         VALUES ($1, $2, $3, $4, 'draft', now() + interval '1 day')`,
        [ownLookup, randomBytes(32), ownProjectId, `Spec ${ownLookup}`],
    );
});

afterAll(async () => {
    if (!owner) return;
    await owner.query('DELETE FROM admin.api_keys WHERE lookup = $1', [
        ownLookup,
    ]);
    await owner.query('DELETE FROM release_projects WHERE id = $1', [
        ownProjectId,
    ]);
    await admin.end();
    await owner.end();
});

describe.skipIf(!DATABASE_URL)('CI API key queries', () => {
    it('finds the seeded key by lookup, with its hash matching the token', async () => {
        const row = await findApiKey(admin, LOOKUP);
        expect(row).toMatchObject({
            name: 'Dev used',
            scope: 'publish',
            branches: [],
            revokedAt: null,
        });
        expect(row!.expiresAt).toBeInstanceOf(Date);
        expect(Buffer.from(row!.secretHash)).toEqual(
            Buffer.from(await hashToken(TOKEN)),
        );
    });

    it('finds nothing for an unknown lookup', async () => {
        expect(await findApiKey(admin, 'aaaaaaaaaaaa')).toBeNull();
    });

    it('records a use at most once a minute', async () => {
        const row = (await findApiKey(admin, ownLookup))!;
        await owner.query(
            "UPDATE admin.api_keys SET last_used_at = now() - interval '2 minutes' WHERE id = $1",
            [row.id],
        );

        await touchApiKey(admin, row.id, '203.0.113.9');
        const first = await owner.query(
            'SELECT last_used_at, host(last_used_ip) AS ip FROM admin.api_keys WHERE id = $1',
            [row.id],
        );
        expect(first.rows[0].ip).toBe('203.0.113.9');
        expect(Date.now() - first.rows[0].last_used_at.getTime()).toBeLessThan(
            60_000,
        );

        await touchApiKey(admin, row.id, '203.0.113.10');
        const second = await owner.query(
            'SELECT last_used_at, host(last_used_ip) AS ip FROM admin.api_keys WHERE id = $1',
            [row.id],
        );
        expect(second.rows[0].ip).toBe('203.0.113.9');
        expect(second.rows[0].last_used_at).toEqual(first.rows[0].last_used_at);
    });
});
