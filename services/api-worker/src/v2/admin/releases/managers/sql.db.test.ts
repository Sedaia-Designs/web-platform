// Spec for the project manager queries against a real PostgreSQL with every migration applied:
// the grant, the manage lookups, the listing and the removal, run as the role production's
// Hyperdrive uses so its grants are checked.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own project, release and users, and removes them afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    addManager,
    findManagerCandidate,
    getManager,
    isProjectManager,
    listManagers,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
    removeManager,
} from './sql';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const suffix = randomBytes(4).toString('hex');
const SLUG = `e2e-managers-${suffix}`;
const OTHER_SLUG = `e2e-managers-other-${suffix}`;

let owner: Client;
let admin: Client;
let projectId: string;
let otherProjectId: string;
let releaseId: string;
let granter: string;
let mika: string;
let noa: string;
let sudoer: string;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

async function addUser(
    name: string,
    role: 'user' | 'sudoer',
    disabled = false,
): Promise<string> {
    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO admin.users (username, display_name, password_hash, role, webauthn_user_handle, password_reset_required, disabled_at)
         VALUES ($1, $2, 'x', $3, $4, FALSE, CASE WHEN $5 THEN now() END)
         RETURNING id`,
        [`e2e-${name}-${suffix}`, name, role, randomBytes(64), disabled],
    );
    return rows[0]!.id;
}

async function addProject(slug: string, prefix: string): Promise<string> {
    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO release_projects (slug, name, cdn_prefix, multi_build, version_folders)
         VALUES ($1, 'E2E Managers', $2, FALSE, FALSE)
         RETURNING id`,
        [slug, prefix],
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

    projectId = await addProject(SLUG, `e2e/managers-${suffix}/`);
    otherProjectId = await addProject(
        OTHER_SLUG,
        `e2e/managers-other-${suffix}/`,
    );
    await owner.query(
        `INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
         VALUES ($1, 'stable', 'S', '', 0)`,
        [projectId],
    );
    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO releases (project_id, branch_key, version)
         VALUES ($1, 'stable', '1.0.0')
         RETURNING id`,
        [projectId],
    );
    releaseId = rows[0]!.id;
    granter = await addUser('granter', 'user');
    mika = await addUser('mika', 'user');
    noa = await addUser('noa', 'user', true);
    sudoer = await addUser('sudoer', 'sudoer');
});

afterAll(async () => {
    if (!owner) return;
    await owner.query('DELETE FROM releases WHERE id = $1', [releaseId]);
    await owner.query('DELETE FROM release_branches WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM release_projects WHERE slug LIKE $1', [
        `e2e-managers-%${suffix}`,
    ]);
    await owner.query('DELETE FROM admin.users WHERE username LIKE $1', [
        `e2e-%-${suffix}`,
    ]);
    await admin.end();
    await owner.end();
});
// endregion

describe.skipIf(!DATABASE_URL)('project managers', () => {
    it('resolves a release and a slug to their project', async () => {
        expect(await releaseProjectId(admin, releaseId)).toBe(projectId);
        expect(
            await releaseProjectId(
                admin,
                '99999999-9999-4999-8999-999999999999',
            ),
        ).toBeNull();
        expect(await projectIdBySlug(admin, SLUG)).toBe(projectId);
        expect(await projectIdBySlug(admin, `missing-${suffix}`)).toBeNull();
    });

    it('finds a user by username, in any case, with the role and disabled flag', async () => {
        expect(await findManagerCandidate(admin, `E2E-Mika-${suffix}`)).toEqual(
            {
                id: mika,
                username: `e2e-mika-${suffix}`,
                role: 'user',
                disabled: false,
            },
        );
        expect(
            (await findManagerCandidate(admin, `e2e-noa-${suffix}`))?.disabled,
        ).toBe(true);
        expect(
            await findManagerCandidate(admin, `nobody-${suffix}`),
        ).toBeNull();
    });

    it('grants manage once, and keeps the first grant', async () => {
        expect(await isProjectManager(admin, mika, projectId)).toBe(false);

        expect(await addManager(admin, projectId, mika, granter)).toBe(true);
        const first = await getManager(admin, projectId, mika);
        expect(await addManager(admin, projectId, mika, sudoer)).toBe(false);

        expect(await getManager(admin, projectId, mika)).toEqual(first);
        expect(first).toMatchObject({
            username: `e2e-mika-${suffix}`,
            displayName: 'mika',
            role: 'user',
            grantedBy: `e2e-granter-${suffix}`,
        });
        expect(typeof first!.grantedAt).toBe('string');
    });

    it('checks manage for the project granted only', async () => {
        expect(await isProjectManager(admin, mika, projectId)).toBe(true);
        expect(await isProjectManager(admin, mika, otherProjectId)).toBe(false);
        expect(await isProjectManager(admin, noa, projectId)).toBe(false);
    });

    it('lists the projects a user manages', async () => {
        await addManager(admin, otherProjectId, mika, granter);

        expect((await managedProjectIds(admin, mika)).sort()).toEqual(
            [projectId, otherProjectId].sort(),
        );
        expect(await managedProjectIds(admin, noa)).toEqual([]);
    });

    it("lists a project's managers by username, with a grantor who is gone as null", async () => {
        await addManager(admin, projectId, noa, granter);
        await owner.query('DELETE FROM admin.users WHERE id = $1', [granter]);

        const managers = await listManagers(admin, projectId);

        expect(managers.map((m) => m.username)).toEqual([
            `e2e-mika-${suffix}`,
            `e2e-noa-${suffix}`,
        ]);
        expect(managers.map((m) => m.grantedBy)).toEqual([null, null]);
        expect(await listManagers(admin, otherProjectId)).toHaveLength(1);
    });

    it('removes a manager once', async () => {
        expect(await removeManager(admin, projectId, mika)).toBe(true);
        expect(await removeManager(admin, projectId, mika)).toBe(false);

        expect(await isProjectManager(admin, mika, projectId)).toBe(false);
        expect(await isProjectManager(admin, mika, otherProjectId)).toBe(true);
    });

    it('drops the grants with the user and with the project', async () => {
        await owner.query('DELETE FROM admin.users WHERE id = $1', [mika]);
        expect(await listManagers(admin, otherProjectId)).toEqual([]);

        await addManager(admin, otherProjectId, sudoer, noa);
        await owner.query('DELETE FROM release_projects WHERE id = $1', [
            otherProjectId,
        ]);
        expect(await listManagers(admin, otherProjectId)).toEqual([]);
    });
});
