// Spec for the CI key queries and the target builder against a real PostgreSQL with every
// migration and the dev seed applied, run as the role production's Hyperdrive uses so its
// grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It reads the seeded keys and `sakura-character-rig`, and makes its own
// project, releases, keys and user, which it removes afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ciTarget } from '~/v2/ci/lib/target';
import { projectIdBySlug } from '../managers/sql';
import {
    getKey,
    insertKey,
    listKeys,
    projectBranchKeys,
    revokeKey,
} from './sql';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];
const SEEDED_SLUG = 'sakura-character-rig';

const suffix = randomBytes(4).toString('hex');
const SLUG = `e2e-keys-${suffix}`;

let owner: Client;
let admin: Client;
let seededId: string;
let projectId: string;
let userId: string;
const releases: Record<string, string> = {};

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

/** A well-formed random lookup (12 base32 characters). */
function lookup(): string {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
    return Array.from(randomBytes(12), (byte) => alphabet[byte & 31]).join('');
}

function newKey(name: string, branches: string[] = []) {
    return {
        projectId,
        name,
        scope: 'draft' as const,
        branches,
        expiresInDays: 30,
        createdBy: userId,
        lookup: lookup(),
        hash: new Uint8Array(randomBytes(32)),
    };
}

async function addRelease(
    branch: string,
    version: string,
    createdAt: string,
    build?: [key: string, label: string, fileName: string],
): Promise<string> {
    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO releases (project_id, branch_key, version, created_at)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [projectId, branch, version, createdAt],
    );
    const id = rows[0]!.id;
    releases[`${branch}-${version}`] = id;
    if (build) {
        await owner.query(
            `INSERT INTO release_builds (release_id, build_key, label, file_name, display_order)
             VALUES ($1, $2, $3, $4, 0)`,
            [id, ...build],
        );
    }
    return id;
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

    seededId = (await projectIdBySlug(admin, SEEDED_SLUG))!;
    const user = await owner.query<{ id: string }>(
        `INSERT INTO admin.users (username, display_name, password_hash, role, webauthn_user_handle, password_reset_required)
         VALUES ($1, 'Keys', 'x', 'user', $2, FALSE)
         RETURNING id`,
        [`e2e-keys-${suffix}`, randomBytes(64)],
    );
    userId = user.rows[0]!.id;
    const project = await owner.query<{ id: string }>(
        `INSERT INTO release_projects (slug, name, cdn_prefix, multi_build, version_folders, file_name_template)
         VALUES ($1, 'E2E Keys', $2, TRUE, FALSE, '{build}.zip')
         RETURNING id`,
        [SLUG, `e2e/keys-${suffix}/`],
    );
    projectId = project.rows[0]!.id;
    await owner.query(
        `INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
         VALUES ($1, 'stable', 'S', '', 0), ($1, 'edge', 'E', '', 1), ($1, 'empty', 'M', '', 2)`,
        [projectId],
    );
});

afterAll(async () => {
    if (!owner) return;
    await owner.query('DELETE FROM admin.api_keys WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query(
        'DELETE FROM release_builds WHERE release_id IN (SELECT id FROM releases WHERE project_id = $1)',
        [projectId],
    );
    await owner.query(
        'DELETE FROM release_status_labels WHERE project_id = $1',
        [projectId],
    );
    await owner.query('DELETE FROM releases WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM release_branches WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM release_projects WHERE id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM admin.users WHERE id = $1', [userId]);
    await admin.end();
    await owner.end();
});
// endregion

describe.skipIf(!DATABASE_URL)('CI key queries', () => {
    it('lists the seeded keys without any secret column', async () => {
        const keys = await listKeys(admin, seededId);

        expect(keys.map((key) => key.name).sort()).toEqual([
            'Dev revoked',
            'Dev unused',
            'Dev used',
        ]);
        for (const key of keys) {
            expect(Object.keys(key).sort()).toEqual([
                'branches',
                'createdAt',
                'createdBy',
                'expiresAt',
                'id',
                'lastUsedAt',
                'lastUsedIp',
                'name',
                'revokedAt',
                'revokedBy',
                'scope',
            ]);
        }
        const used = keys.find((key) => key.name === 'Dev used')!;
        expect(used).toMatchObject({
            scope: 'publish',
            branches: [],
            createdBy: 'sakurasedaia',
            lastUsedIp: '127.0.0.1',
            revokedAt: null,
        });
        expect(used.lastUsedAt).toEqual(expect.any(String));
        const revoked = keys.find((key) => key.name === 'Dev revoked')!;
        expect(revoked.branches).toEqual(['beta']);
        expect(revoked.revokedAt).toEqual(expect.any(String));
    });

    it('lists the branch keys of a project in display order', async () => {
        expect(await projectBranchKeys(admin, seededId)).toEqual([
            'release',
            'beta',
            'canary',
        ]);
        expect(await projectBranchKeys(admin, projectId)).toEqual([
            'stable',
            'edge',
            'empty',
        ]);
    });

    it('inserts a key, reads it back, refuses a duplicate name and revokes it once', async () => {
        const input = newKey('Round trip', ['edge']);
        const id = (await insertKey(admin, input))!;
        expect(id).toEqual(expect.any(String));

        const key = (await getKey(admin, projectId, id))!;
        expect(key).toMatchObject({
            id,
            name: 'Round trip',
            scope: 'draft',
            branches: ['edge'],
            createdBy: `e2e-keys-${suffix}`,
            lastUsedAt: null,
            revokedAt: null,
            revokedBy: null,
        });
        const days =
            (Date.parse(key.expiresAt) - Date.parse(key.createdAt)) /
            (24 * 60 * 60 * 1000);
        expect(days).toBeCloseTo(30, 1);
        const stored = await owner.query(
            'SELECT lookup, secret_hash FROM admin.api_keys WHERE id = $1',
            [id],
        );
        expect(stored.rows[0].lookup).toBe(input.lookup);
        expect(Buffer.from(stored.rows[0].secret_hash)).toEqual(
            Buffer.from(input.hash),
        );

        expect(await insertKey(admin, { ...newKey('Round trip') })).toBeNull();

        expect(await getKey(admin, seededId, id)).toBeNull();
        expect(await revokeKey(admin, seededId, id, userId)).toBe(false);
        expect(await revokeKey(admin, projectId, id, userId)).toBe(true);
        const revoked = (await getKey(admin, projectId, id))!;
        expect(revoked.revokedAt).toEqual(expect.any(String));
        expect(revoked.revokedBy).toBe(`e2e-keys-${suffix}`);
        expect(await revokeKey(admin, projectId, id, userId)).toBe(false);
        expect(await getKey(admin, projectId, id)).toEqual(revoked);
    });

    it('lists a new key among the project keys, newest first', async () => {
        const id = (await insertKey(admin, newKey('Listed')))!;

        const keys = await listKeys(admin, projectId);

        expect(keys[0]!.id).toBe(id);
    });
});

describe.skipIf(!DATABASE_URL)('CI target', () => {
    it('answers null for a project that does not exist', async () => {
        expect(
            await ciTarget(admin, '99999999-9999-4999-8999-999999999999', []),
        ).toBeNull();
    });

    it('takes every branch and the builds of the first Latest release for a key without branches', async () => {
        const target = await ciTarget(admin, seededId, []);

        expect(target).toEqual({
            project: SEEDED_SLUG,
            branches: [
                { key: 'release', prefix: 'R' },
                { key: 'beta', prefix: 'B' },
                { key: 'canary', prefix: 'C' },
            ],
            fileNameTemplate: 'SACR.{prefix}{version}_{build}.blend',
            builds: [
                {
                    name: 'Pack',
                    label: 'Packaged',
                    fileName: 'SACR.R7.4.1-Pack.zip',
                },
                {
                    name: 'Standard',
                    label: 'Standard',
                    fileName: 'SACR.R7.4.1-Standard.zip',
                },
                {
                    name: 'Lite',
                    label: 'Lite',
                    fileName: 'SACR.R7.4.1-Lite.zip',
                },
            ],
        });
    });

    it('limits branches to the key and picks the Latest of the first allowed branch, in display order', async () => {
        const target = (await ciTarget(admin, seededId, ['canary', 'beta']))!;

        expect(target.branches).toEqual([
            { key: 'beta', prefix: 'B' },
            { key: 'canary', prefix: 'C' },
        ]);
        expect(target.builds.map((build) => build.fileName)).toEqual([
            'SACR.B7.5.0-RC1.zip',
            'SACR.B7.5.0-RC2.zip',
            'SACR.B7.5.0-RC3.zip',
        ]);

        const canary = (await ciTarget(admin, seededId, ['canary']))!;
        expect(canary.branches).toEqual([{ key: 'canary', prefix: 'C' }]);
        expect(canary.builds.map((build) => build.fileName)).toEqual([
            'SACR.C7.2.0-C01.zip',
            'SACR.C7.2.0-C02.zip',
        ]);
    });

    it('has no builds for a project without releases', async () => {
        expect(await ciTarget(admin, projectId, [])).toEqual({
            project: SLUG,
            branches: [
                { key: 'stable', prefix: 'S' },
                { key: 'edge', prefix: 'E' },
                { key: 'empty', prefix: 'M' },
            ],
            fileNameTemplate: '{build}.zip',
            builds: [],
        });
    });

    it('falls back to the newest release that is not deleted, on an allowed branch, without a Latest label', async () => {
        await addRelease('stable', '1.0.0', '2026-01-01T00:00:00Z', [
            'main',
            'Main',
            'old.zip',
        ]);
        await addRelease('stable', '1.1.0', '2026-02-01T00:00:00Z', [
            'main',
            'Main',
            'newer.zip',
        ]);
        const deleted = await addRelease(
            'stable',
            '1.2.0',
            '2026-03-01T00:00:00Z',
            ['main', 'Main', 'deleted.zip'],
        );
        await owner.query(
            `UPDATE releases SET delete_after = now() + interval '1 day' WHERE id = $1`,
            [deleted],
        );
        await addRelease('edge', '2.0.0', '2026-04-01T00:00:00Z', [
            'edge',
            'Edge',
            'edge.zip',
        ]);

        const all = (await ciTarget(admin, projectId, []))!;
        expect(all.builds.map((build) => build.fileName)).toEqual(['edge.zip']);

        const stable = (await ciTarget(admin, projectId, ['stable']))!;
        expect(stable.builds).toEqual([
            { name: 'main', label: 'Main', fileName: 'newer.zip' },
        ]);

        const none = (await ciTarget(admin, projectId, ['empty']))!;
        expect(none.builds).toEqual([]);
    });

    it('prefers a Latest label over a newer release, taking the first allowed branch that has one', async () => {
        await owner.query(
            `INSERT INTO release_status_labels (release_id, project_id, branch_key, label)
             VALUES ($1, $2, 'stable', 'latest'), ($3, $2, 'edge', 'latest')`,
            [releases['stable-1.0.0'], projectId, releases['edge-2.0.0']],
        );

        const stable = (await ciTarget(admin, projectId, ['stable']))!;
        expect(stable.builds[0]!.fileName).toBe('old.zip');

        const both = (await ciTarget(admin, projectId, ['edge', 'stable']))!;
        expect(both.builds[0]!.fileName).toBe('old.zip');

        const all = (await ciTarget(admin, projectId, []))!;
        expect(all.builds[0]!.fileName).toBe('old.zip');
    });
});
