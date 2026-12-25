// Spec for a CI key acting as a release actor, against a real PostgreSQL with every migration
// and the dev seed applied, run as the role production's Hyperdrive uses so its grants are
// checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It reads `sakura-character-rig` and makes its own key, release and
// uploads, which it removes afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeAudit } from '../../lib/sql';
import { createRelease, getUpload, startUpload } from '../sql';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];
const SEEDED_SLUG = 'sakura-character-rig';
const HASH = 'a'.repeat(64);

const suffix = randomBytes(4).toString('hex');
const USERNAME = `ci:${SEEDED_SLUG}/e2e-${suffix}`;

let owner: Client;
let admin: Client;
let projectId: string;
let userId: string;
let keyId: string;
let releaseId: string;

function lookup(): string {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
    return Array.from(randomBytes(12), (byte) => alphabet[byte & 31]).join('');
}

function upload(key: string, who: { userId: string } | { apiKeyId: string }) {
    return {
        buildId: '00000000-0000-4000-8000-000000000000',
        key,
        size: 10,
        contentType: 'application/x-blender',
        sha256: HASH,
        ...who,
    };
}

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

    projectId = (
        await owner.query(`SELECT id FROM release_projects WHERE slug = $1`, [
            SEEDED_SLUG,
        ])
    ).rows[0].id;
    userId = (
        await owner.query(
            `SELECT id FROM admin.users WHERE username = 'sakurasedaia'`,
        )
    ).rows[0].id;
    keyId = (
        await owner.query(
            `INSERT INTO admin.api_keys (lookup, secret_hash, project_id, name, scope, expires_at)
             VALUES ($1, $2, $3, $4, 'draft', now() + interval '1 day') RETURNING id`,
            [lookup(), randomBytes(32), projectId, `e2e-${suffix}`],
        )
    ).rows[0].id;
});

afterAll(async () => {
    if (!owner) return;
    await owner.query(`DELETE FROM releases WHERE id = $1`, [releaseId]);
    await owner.query(
        `DELETE FROM admin.storage_uploads WHERE key LIKE $1 OR api_key_id = $2`,
        [`e2e-${suffix}/%`, keyId],
    );
    await owner.query(`DELETE FROM admin.audit_log WHERE username = $1`, [
        USERNAME,
    ]);
    await owner.query(`DELETE FROM admin.api_keys WHERE id = $1`, [keyId]);
    await admin.end();
    await owner.end();
});

describe.skipIf(!DATABASE_URL)('a key as a release actor', () => {
    it('stores a key-owned upload, which only the key can load', async () => {
        const key = `e2e-${suffix}/key.blend`;
        const id = await startUpload(
            admin,
            upload(key, { apiKeyId: keyId }),
            '1 day',
        );

        const { rows } = await owner.query(
            `SELECT user_id, api_key_id FROM admin.storage_uploads WHERE id = $1`,
            [id],
        );
        expect(rows).toEqual([{ user_id: null, api_key_id: keyId }]);
        expect(await getUpload(admin, id, { apiKeyId: keyId })).toMatchObject({
            id,
            key,
            expectedSize: 10,
        });
        expect(await getUpload(admin, id, userId)).toBeNull();
    });

    it('stores a user-owned upload, which a key cannot load', async () => {
        const id = await startUpload(
            admin,
            upload(`e2e-${suffix}/user.blend`, { userId }),
            '1 day',
        );

        const { rows } = await owner.query(
            `SELECT user_id, api_key_id FROM admin.storage_uploads WHERE id = $1`,
            [id],
        );
        expect(rows).toEqual([{ user_id: userId, api_key_id: null }]);
        expect(await getUpload(admin, id, userId)).not.toBeNull();
        expect(await getUpload(admin, id, { apiKeyId: keyId })).toBeNull();
    });

    it('rejects an upload with both owners or neither', async () => {
        const insert = (user: string | null, key: string | null) =>
            owner.query(
                `INSERT INTO admin.storage_uploads
                     (bucket, key, expected_size, content_type, overwrite, user_id, api_key_id, expires_at)
                 VALUES ('b', $1, 1, 'x', false, $2, $3, now() + interval '1 day')`,
                [`e2e-${suffix}/bad.blend`, user, key],
            );
        await expect(insert(userId, keyId)).rejects.toMatchObject({
            constraint: 'storage_uploads_one_owner',
        });
        await expect(insert(null, null)).rejects.toMatchObject({
            constraint: 'storage_uploads_one_owner',
        });
    });

    it('records a key on the audit entry and on the release it created', async () => {
        await writeAudit(admin, {
            userId: null,
            apiKeyId: keyId,
            username: USERNAME,
            action: 'release.create',
            result: 'success',
            ip: null,
            userAgent: null,
        });
        const { rows } = await owner.query(
            `SELECT user_id, api_key_id FROM admin.audit_log WHERE username = $1`,
            [USERNAME],
        );
        expect(rows).toEqual([{ user_id: null, api_key_id: keyId }]);

        releaseId = await createRelease(admin, projectId, {
            branch_key: 'canary',
            version: `0.0.0-e2e.${suffix}`,
            product_name: null,
            requires_version: null,
            requires_version_basis: null,
            license_name: null,
            changelog_md: '',
            notes_md: '',
            created_by_api_key: keyId,
        });
        const created = await owner.query(
            `SELECT created_by_api_key FROM releases WHERE id = $1`,
            [releaseId],
        );
        expect(created.rows).toEqual([{ created_by_api_key: keyId }]);
    });
});
