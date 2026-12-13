// Spec for the listing sync's writes against a real PostgreSQL with every migration applied: what
// each write stores and reports, that it never bumps `updated_at`, and that a listing edited
// meanwhile is left alone.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own project and listings, and removes them afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    listDueListings,
    writeSyncFailure,
    writeSyncSuccess,
    type DueListing,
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
    await owner.query('DELETE FROM release_listings WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM release_branches WHERE project_id = $1', [
        projectId,
    ]);
    await owner.query('DELETE FROM release_projects WHERE id = $1', [
        projectId,
    ]);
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
