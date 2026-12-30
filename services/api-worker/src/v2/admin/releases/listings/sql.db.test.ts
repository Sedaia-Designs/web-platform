// Spec for the listing sync's writes against a real PostgreSQL with every migration applied: what
// each write stores and reports, that it never bumps `updated_at`, and that a listing edited
// meanwhile is left alone.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own project and listings, and removes them afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listingConflictMessage } from '../errors';
import { getProject } from '../sql';
import {
    deleteListing,
    getListing,
    insertListing,
    listDueListings,
    listListings,
    lockListing,
    mappedBranchKeys,
    orderListings,
    updateListing,
    writeSyncFailure,
    writeSyncSuccess,
    type DueListing,
    type ListingSave,
} from './sql';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const suffix = randomBytes(4).toString('hex');
const SLUG = `e2e-listings-${suffix}`;
const PAGE_URL = 'https://plugins.jetbrains.com/plugin/1-e2e';

let owner: Client;
/** Runs as the role production's Hyperdrive uses, so the grants are checked. */
let admin: Client;
let projectId: string;
/** The listing the success spec syncs, which the failure spec carries on. */
let syncedId: string;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

/** Adds a listing to the test project with a unique identity, and returns its id. */
async function addListing(
    order: number,
    columns: { hidden?: boolean } = {},
): Promise<string> {
    const identity = `${suffix}${order}`;
    const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO release_listings (project_id, platform, fields, identity, hidden, display_order)
         VALUES ($1, 'jetbrains-marketplace', $2::jsonb, $3, $4, $5)
         RETURNING id`,
        [
            projectId,
            JSON.stringify({ pluginId: identity }),
            identity,
            columns.hidden ?? false,
            order,
        ],
    );
    return rows[0].id;
}

async function due(id: string): Promise<DueListing | undefined> {
    const listings = await listDueListings(admin, '6 hours', 1000);
    return listings.find((listing) => listing.id === id);
}

async function row(id: string) {
    const { rows } = await owner.query(
        `SELECT snapshot, page_url, state, synced_at, sync_error, updated_at::text
         FROM release_listings WHERE id = $1`,
        [id],
    );
    return rows[0];
}

async function catalogListings(): Promise<unknown[]> {
    const { rows } = await owner.query<{ data: { listings: unknown[] } }>(
        'SELECT data FROM release_catalog WHERE project_slug = $1',
        [SLUG],
    );
    return rows[0].data.listings;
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
        `INSERT INTO release_projects (slug, name, cdn_prefix, multi_build, version_folders)
         VALUES ($1, 'E2E Listings', $2, FALSE, FALSE)
         RETURNING id`,
        [SLUG, `e2e/listings-${suffix}/`],
    );
    projectId = rows[0].id;
    await owner.query(
        `INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
         VALUES ($1, 'canary', 'C', '', 1), ($1, 'beta', 'B', '', 0)`,
        [projectId],
    );
});

afterAll(async () => {
    if (!owner) return;
    const projects = `(SELECT id FROM release_projects WHERE slug LIKE $1)`;
    const like = [`e2e-listings-${suffix}%`];
    await owner.query(
        `DELETE FROM release_listings WHERE project_id IN ${projects}`,
        like,
    );
    await owner.query(
        `DELETE FROM release_branches WHERE project_id IN ${projects}`,
        like,
    );
    await owner.query('DELETE FROM release_projects WHERE slug LIKE $1', like);
    await admin.end();
    await owner.end();
});
// endregion

describe.skipIf(!DATABASE_URL)('listing sync writes', () => {
    it('lists a never-synced listing with its branches in order', async () => {
        const id = await addListing(0);

        expect(await due(id)).toEqual({
            id,
            projectSlug: SLUG,
            platform: 'jetbrains-marketplace',
            fields: { pluginId: `${suffix}0` },
            identity: `${suffix}0`,
            branchKeys: ['beta', 'canary'],
            updatedAt: (await row(id)).updated_at,
        });
    });

    it('stores a success without bumping updated_at, and reports what changed', async () => {
        const id = await addListing(1);
        syncedId = id;
        const listing = (await due(id))!;

        const first = await writeSyncSuccess(admin, listing, {
            snapshot: { name: 'E2E', downloads: 1 },
            pageUrl: PAGE_URL,
            state: 'pending',
        });
        expect(first).toEqual({
            snapshotChanged: true,
            oldState: null,
            state: 'pending',
            oldPageUrl: null,
            pageUrl: PAGE_URL,
            catalogChanged: true,
        });
        const stored = await row(id);
        expect(stored).toMatchObject({
            snapshot: { name: 'E2E', downloads: 1 },
            page_url: PAGE_URL,
            state: 'pending',
            sync_error: null,
            updated_at: listing.updatedAt,
        });
        expect(stored.synced_at).not.toBeNull();
        expect(await due(id)).toBeUndefined();

        // The same snapshot, its keys in another order, changes nothing
        const again = await writeSyncSuccess(admin, listing, {
            snapshot: { downloads: 1, name: 'E2E' },
            pageUrl: PAGE_URL,
            state: 'pending',
        });
        expect(again).toMatchObject({
            snapshotChanged: false,
            catalogChanged: false,
        });
        expect(await catalogListings()).toEqual([
            expect.objectContaining({ state: 'pending', pageUrl: PAGE_URL }),
        ]);
    });

    it('keeps the snapshot on a failure, setting error or missing, and shows it in the catalog', async () => {
        const id = syncedId;
        const { updated_at: updatedAt } = await row(id);

        const outage = await writeSyncFailure(
            admin,
            { id, updatedAt },
            {
                message: 'answered 503',
                state: 'error',
                pageUrl: 'https://plugins.jetbrains.com/plugin/ignored',
            },
        );
        expect(outage).toEqual({
            snapshotChanged: false,
            oldState: 'pending',
            state: 'error',
            oldPageUrl: PAGE_URL,
            pageUrl: PAGE_URL,
            catalogChanged: true,
        });
        expect(await row(id)).toMatchObject({
            snapshot: { name: 'E2E', downloads: 1 },
            page_url: PAGE_URL,
            state: 'error',
            sync_error: 'answered 503',
            updated_at: updatedAt,
        });
        expect(await catalogListings()).toEqual([
            expect.objectContaining({
                state: 'error',
                pageUrl: PAGE_URL,
                snapshot: { name: 'E2E', downloads: 1 },
            }),
        ]);

        const gone = await writeSyncFailure(
            admin,
            { id, updatedAt },
            { message: 'answered 404', state: 'missing', pageUrl: null },
        );
        expect(gone).toMatchObject({
            oldState: 'error',
            state: 'missing',
            catalogChanged: true,
        });
        expect(await row(id)).toMatchObject({
            snapshot: { name: 'E2E', downloads: 1 },
            state: 'missing',
            sync_error: 'answered 404',
            updated_at: updatedAt,
        });
        expect(await catalogListings()).toEqual([
            expect.objectContaining({ state: 'missing' }),
        ]);

        // The same failure again changes nothing the catalog shows
        const repeat = await writeSyncFailure(
            admin,
            { id, updatedAt },
            { message: 'answered 404', state: 'missing', pageUrl: null },
        );
        expect(repeat).toMatchObject({ catalogChanged: false });

        // Back on the platform: the next success restores it and clears the error
        const back = await writeSyncSuccess(
            admin,
            { id, updatedAt },
            {
                snapshot: { name: 'E2E', downloads: 1 },
                pageUrl: PAGE_URL,
                state: 'live',
            },
        );
        expect(back).toMatchObject({
            snapshotChanged: false,
            oldState: 'missing',
            state: 'live',
            catalogChanged: true,
        });
        expect(await row(id)).toMatchObject({ sync_error: null });
    });

    it('stores error with no snapshot and a page URL from the fields for a listing never synced', async () => {
        const id = await addListing(2);
        const listing = (await due(id))!;

        const write = await writeSyncFailure(admin, listing, {
            message: 'timeout',
            state: 'error',
            pageUrl: 'https://plugins.jetbrains.com/plugin/2',
        });

        expect(write).toEqual({
            snapshotChanged: false,
            oldState: null,
            state: 'error',
            oldPageUrl: null,
            pageUrl: 'https://plugins.jetbrains.com/plugin/2',
            catalogChanged: true,
        });
        expect(await row(id)).toMatchObject({
            snapshot: null,
            page_url: 'https://plugins.jetbrains.com/plugin/2',
            state: 'error',
            sync_error: 'timeout',
        });
        expect(await catalogListings()).toContainEqual(
            expect.objectContaining({
                state: 'error',
                pageUrl: 'https://plugins.jetbrains.com/plugin/2',
                snapshot: null,
            }),
        );
    });

    it('stores error with no snapshot and no page URL when the fields give none', async () => {
        const id = await addListing(5);
        const listing = (await due(id))!;

        await writeSyncFailure(admin, listing, {
            message: 'bad fields',
            state: 'error',
            pageUrl: null,
        });

        expect(await row(id)).toMatchObject({
            snapshot: null,
            page_url: null,
            state: 'error',
        });
        expect(await catalogListings()).toContainEqual(
            expect.objectContaining({
                state: 'error',
                pageUrl: null,
                snapshot: null,
            }),
        );
    });

    it('accepts an error row without a snapshot and refuses a live one', async () => {
        const id = await addListing(6);
        await expect(
            owner.query(
                "UPDATE release_listings SET state = 'error' WHERE id = $1",
                [id],
            ),
        ).resolves.toBeDefined();
        await expect(
            owner.query(
                "UPDATE release_listings SET state = 'missing', page_url = $2 WHERE id = $1",
                [id, PAGE_URL],
            ),
        ).resolves.toBeDefined();
        for (const state of ['live', 'pending', 'unavailable']) {
            await expect(
                owner.query(
                    'UPDATE release_listings SET state = $2, page_url = $3 WHERE id = $1',
                    [id, state, PAGE_URL],
                ),
            ).rejects.toThrow(/release_listings_snapshotless_state_is_failure/);
        }
        // A snapshot needs its state and page URL
        await expect(
            owner.query(
                `UPDATE release_listings SET snapshot = '{}'::jsonb, state = NULL, page_url = NULL
                 WHERE id = $1`,
                [id],
            ),
        ).rejects.toThrow(/release_listings_snapshot_has_state_and_page_url/);
        await expect(
            owner.query(
                `UPDATE release_listings SET snapshot = '{}'::jsonb, state = 'live', page_url = NULL
                 WHERE id = $1`,
                [id],
            ),
        ).rejects.toThrow(/release_listings_snapshot_has_state_and_page_url/);
        await expect(
            owner.query(
                "UPDATE release_listings SET state = 'broken' WHERE id = $1",
                [id],
            ),
        ).rejects.toThrow(/violates check constraint/);
    });

    it('does not count a hidden listing as a catalog change', async () => {
        const id = await addListing(3, { hidden: true });
        const listing = (await due(id))!;

        const write = await writeSyncSuccess(admin, listing, {
            snapshot: { name: 'Hidden' },
            pageUrl: PAGE_URL,
            state: 'live',
        });

        expect(write).toMatchObject({
            snapshotChanged: true,
            catalogChanged: false,
        });
    });

    it('leaves a listing whose fields were saved meanwhile', async () => {
        const id = await addListing(4);
        const listing = (await due(id))!;

        await owner.query(
            `UPDATE release_listings SET fields = fields || '{"xmlId": "com.example.E2E"}'
             WHERE id = $1`,
            [id],
        );
        const edited = await row(id);
        expect(edited.updated_at).not.toBe(listing.updatedAt);

        expect(
            await writeSyncSuccess(admin, listing, {
                snapshot: { name: 'Stale' },
                pageUrl: PAGE_URL,
                state: 'live',
            }),
        ).toBeNull();
        expect(
            await writeSyncFailure(admin, listing, {
                message: 'stale',
                state: 'missing',
                pageUrl: PAGE_URL,
            }),
        ).toBeNull();
        expect(await row(id)).toMatchObject({
            snapshot: null,
            state: null,
            synced_at: null,
            sync_error: null,
        });
    });
});

describe.skipIf(!DATABASE_URL)('listing panel queries', () => {
    const PANEL_SLUG = `${SLUG}-panel`;
    let panelId: string;

    function save(identity: string, overrides: Partial<ListingSave> = {}) {
        return {
            fields: { pluginId: identity },
            identity,
            snapshot: null,
            pageUrl: null,
            state: null,
            syncError: null,
            ...overrides,
        } satisfies ListingSave;
    }

    function add(
        identity: string,
        overrides: Partial<ListingSave> & { platform?: string } = {},
    ) {
        const { platform = 'jetbrains-marketplace', ...rest } = overrides;
        return insertListing(admin, panelId, {
            platform,
            ...save(identity, rest),
        });
    }

    beforeAll(async () => {
        const { rows } = await owner.query<{ id: string }>(
            `INSERT INTO release_projects (slug, name, cdn_prefix, multi_build, version_folders)
             VALUES ($1, 'E2E Panel', $2, FALSE, FALSE)
             RETURNING id`,
            [PANEL_SLUG, `e2e/listings-panel-${suffix}/`],
        );
        panelId = rows[0].id;
        await owner.query(
            `INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
             VALUES ($1, 'beta', 'B', '', 0), ($1, 'canary', 'C', '', 1),
                    ($1, 'stable', 'S', '', 2)`,
            [panelId],
        );
    });

    it('adds listings at the end of the order, the first at 0, marked synced now', async () => {
        const first = await add(`${suffix}p1`);
        const second = await add(`${suffix}p2`, {
            snapshot: { name: 'Two' },
            pageUrl: PAGE_URL,
            state: 'live',
        });

        const listings = await listListings(admin, panelId);
        expect(listings.map((l) => [l.id, l.displayOrder])).toEqual([
            [first, 0],
            [second, 1],
        ]);
        expect(listings[0]).toMatchObject({
            platform: 'jetbrains-marketplace',
            fields: { pluginId: `${suffix}p1` },
            identity: `${suffix}p1`,
            snapshot: null,
            pageUrl: null,
            state: null,
            syncError: null,
            hidden: false,
            perReleaseVersions: false,
            versionScheme: 'semver',
        });
        expect(listings[0].syncedAt).toEqual(expect.any(String));
        expect(listings[1]).toMatchObject({
            snapshot: { name: 'Two' },
            pageUrl: PAGE_URL,
            state: 'live',
        });
        // Timestamps keep their microseconds, as the other rows' do
        expect(listings[0].updatedAt).toMatch(
            /^\d{4}-\d\d-\d\dT[\d:]+\.\d+(\+|-)\d\d:\d\d$/,
        );
    });

    it('refuses a second listing of the same platform and identity', async () => {
        const error = await add(`${suffix}p1`).catch((e: unknown) => e);

        expect(listingConflictMessage(error)).toBe(
            'This listing is already on a project.',
        );
        // The same identity on another platform is another listing
        const other = await add(`${suffix}p1`, {
            platform: 'blender-extensions',
        });
        expect(other).toEqual(expect.any(String));
        await deleteListing(admin, panelId, other);
    });

    it('gets and locks a listing of its own project only', async () => {
        const [listing] = await listListings(admin, panelId);
        const found = await getListing(admin, panelId, listing.id);
        const { rows } = await owner.query<{ updated_at: string }>(
            'SELECT updated_at::text FROM release_listings WHERE id = $1',
            [listing.id],
        );

        expect(found).toEqual({
            listing,
            updatedAt: rows[0].updated_at,
        });
        expect(await getListing(admin, projectId, listing.id)).toBeNull();

        await admin.query('BEGIN');
        try {
            const locked = await lockListing(
                admin,
                panelId,
                listing.id,
                listing.updatedAt,
            );
            expect(locked).toEqual({ listing, current: true });
            expect(
                (
                    await lockListing(
                        admin,
                        panelId,
                        listing.id,
                        '2020-01-01T00:00:00+00:00',
                    )
                )?.current,
            ).toBe(false);
            expect(
                await lockListing(
                    admin,
                    projectId,
                    listing.id,
                    listing.updatedAt,
                ),
            ).toBeNull();
        } finally {
            await admin.query('ROLLBACK');
        }
    });

    it('saves fields with the sync results together, bumping updated_at, and hidden alone', async () => {
        const [listing] = await listListings(admin, panelId);

        await updateListing(admin, listing.id, {
            save: save(`${suffix}p1x`, {
                fields: { pluginId: `${suffix}p1x`, channels: { beta: 'dev' } },
                snapshot: { name: 'One' },
                pageUrl: PAGE_URL,
                state: 'pending',
            }),
        });
        const saved = (await getListing(admin, panelId, listing.id))!.listing;
        expect(saved).toMatchObject({
            fields: { pluginId: `${suffix}p1x`, channels: { beta: 'dev' } },
            identity: `${suffix}p1x`,
            snapshot: { name: 'One' },
            pageUrl: PAGE_URL,
            state: 'pending',
            syncError: null,
            hidden: false,
        });
        expect(saved.updatedAt).not.toBe(listing.updatedAt);
        expect(Date.parse(saved.syncedAt!)).toBeGreaterThan(
            Date.parse(listing.syncedAt!) - 1,
        );

        await updateListing(admin, listing.id, { hidden: true });
        const hidden = (await getListing(admin, panelId, listing.id))!.listing;
        expect(hidden).toMatchObject({
            hidden: true,
            fields: saved.fields,
            snapshot: { name: 'One' },
            state: 'pending',
        });
        expect(hidden.updatedAt).not.toBe(saved.updatedAt);
        expect(hidden.syncedAt).toBe(saved.syncedAt);

        // Nothing to change writes nothing
        await updateListing(admin, listing.id, {});
        expect(
            (await getListing(admin, panelId, listing.id))!.listing.updatedAt,
        ).toBe(hidden.updatedAt);
    });

    it('saves the per-release versions switch and the version scheme, each bumping updated_at', async () => {
        const [listing] = await listListings(admin, panelId);

        await updateListing(admin, listing.id, { perReleaseVersions: true });
        const switched = (await getListing(admin, panelId, listing.id))!
            .listing;
        expect(switched).toMatchObject({
            perReleaseVersions: true,
            versionScheme: 'semver',
            fields: listing.fields,
        });
        expect(switched.updatedAt).not.toBe(listing.updatedAt);

        await updateListing(admin, listing.id, { versionScheme: 'free' });
        const scheme = (await getListing(admin, panelId, listing.id))!.listing;
        expect(scheme).toMatchObject({
            perReleaseVersions: true,
            versionScheme: 'free',
        });
        expect(scheme.updatedAt).not.toBe(switched.updatedAt);

        await expect(
            owner.query(
                `UPDATE release_listings SET version_scheme = 'calver' WHERE id = $1`,
                [listing.id],
            ),
        ).rejects.toMatchObject({ code: '23514' });

        await updateListing(admin, listing.id, {
            perReleaseVersions: false,
            versionScheme: 'semver',
        });
        expect(
            (await getListing(admin, panelId, listing.id))!.listing,
        ).toMatchObject({ perReleaseVersions: false, versionScheme: 'semver' });
    });

    it('finds the removed branches a JetBrains listing maps', async () => {
        // The first listing maps beta; the second has no channels
        expect(
            await mappedBranchKeys(admin, panelId, [
                'beta',
                'canary',
                'stable',
            ]),
        ).toEqual(['beta']);
        expect(await mappedBranchKeys(admin, panelId, ['canary'])).toEqual([]);
        expect(await mappedBranchKeys(admin, panelId, [])).toEqual([]);
        expect(await mappedBranchKeys(admin, projectId, ['beta'])).toEqual([]);

        // A Blender listing's fields don't map channels, whatever they hold
        await add(`${suffix}p3`, {
            platform: 'blender-extensions',
            fields: { extensionId: `${suffix}p3`, channels: { canary: 'x' } },
        });
        // A listing whose channels aren't an object is no mapping, and doesn't fail the query
        await add(`${suffix}p4`, {
            fields: { pluginId: `${suffix}p4`, channels: 'beta' },
        });
        expect(
            await mappedBranchKeys(admin, panelId, ['beta', 'canary']),
        ).toEqual(['beta']);
    });

    it('lists listings on the project response in display order, as badges', async () => {
        const project = (await getProject(admin, PANEL_SLUG))!;
        const listings = await listListings(admin, panelId);

        expect(project.listings).toEqual(
            listings.map(({ id, platform, state, hidden }) => ({
                id,
                platform,
                state,
                hidden,
            })),
        );
        expect(project.listings[0]).toMatchObject({
            state: 'pending',
            hidden: true,
        });
        // A project without listings has an empty array
        await owner.query(
            `INSERT INTO release_projects (slug, name, cdn_prefix, multi_build, version_folders)
             VALUES ($1, 'E2E Empty', $2, FALSE, FALSE)`,
            [`${SLUG}-empty`, `e2e/listings-empty-${suffix}/`],
        );
        expect((await getProject(admin, `${SLUG}-empty`))!.listings).toEqual(
            [],
        );
    });

    it('reorders listings, swapping places, and reports whether any moved', async () => {
        const before = (await listListings(admin, panelId)).map((l) => l.id);
        const reversed = [...before].reverse();

        await admin.query('BEGIN');
        let moved: boolean;
        try {
            moved = await orderListings(admin, panelId, reversed);
            await admin.query('COMMIT');
        } catch (error) {
            await admin.query('ROLLBACK');
            throw error;
        }
        expect(moved).toBe(true);
        expect((await listListings(admin, panelId)).map((l) => l.id)).toEqual(
            reversed,
        );

        expect(await orderListings(admin, panelId, reversed)).toBe(false);
    });

    it('deletes a listing and says whether the catalog showed it', async () => {
        const shown = await add(`${suffix}p5`, {
            snapshot: { name: 'Shown' },
            pageUrl: PAGE_URL,
            state: 'live',
        });
        const unsynced = await add(`${suffix}p6`);
        const hidden = await add(`${suffix}p7`, {
            snapshot: { name: 'Hidden' },
            pageUrl: PAGE_URL,
            state: 'live',
        });
        await updateListing(admin, hidden, { hidden: true });

        expect(await deleteListing(admin, projectId, shown)).toBeNull();
        expect(await deleteListing(admin, panelId, shown)).toBe(true);
        expect(await deleteListing(admin, panelId, unsynced)).toBe(false);
        expect(await deleteListing(admin, panelId, hidden)).toBe(false);
        expect(await deleteListing(admin, panelId, shown)).toBeNull();
        expect(await getListing(admin, panelId, shown)).toBeNull();
    });
});
