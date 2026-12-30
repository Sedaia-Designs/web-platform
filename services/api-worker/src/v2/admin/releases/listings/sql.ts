import type { ListingState } from '@sedaia/types/api/v2/responses';
import type { Client } from 'pg';
import type { ListingVersionScheme, ReleaseListingResponse } from '../types';

/**
 * Queries for marketplace listings: the panel's reads and edits, and the syncs. A sync writes
 * only `snapshot`, `page_url`, `state`, `synced_at` and `sync_error`, which the `updated_at`
 * trigger doesn't watch, so it never makes an admin's open form stale.
 */

/** Longest `sync_error` stored; a platform's message past it is cut. */
export const SYNC_ERROR_MAX_LENGTH = 500;

/** A listing as the cron trigger syncs it. */
export interface DueListing {
    id: string;
    projectSlug: string;
    platform: string;
    /** As stored; checked against the registry before the sync. */
    fields: unknown;
    identity: string;
    /** The project's branch keys in display order. */
    branchKeys: string[];
    /** The row's version when read, as text so it keeps its microseconds. */
    updatedAt: string;
}

/**
 * Lists listings never synced, or last tried at least `interval` ago, never-synced first, then
 * the longest waiting.
 *
 * @param interval A Postgres interval, `LISTING_SYNC_INTERVAL`.
 */
export async function listDueListings(
    db: Client,
    interval: string,
    limit: number,
): Promise<DueListing[]> {
    const { rows } = await db.query<DueListing>({
        text: `SELECT l.id, p.slug AS "projectSlug", l.platform, l.fields, l.identity,
                      l.updated_at::text AS "updatedAt",
                      COALESCE((SELECT array_agg(b.branch_key ORDER BY b.display_order)
                                FROM release_branches b WHERE b.project_id = l.project_id),
                               '{}') AS "branchKeys"
               FROM release_listings l
               JOIN release_projects p ON p.id = l.project_id
               WHERE l.synced_at IS NULL OR l.synced_at <= now() - $1::interval
               ORDER BY l.synced_at NULLS FIRST, l.id
               LIMIT $2`,
        values: [interval, limit],
    });
    return rows;
}

/** What a sync write changed, or null when the listing was edited or removed meanwhile. */
export interface SyncWrite {
    snapshotChanged: boolean;
    oldState: ListingState | null;
    state: ListingState | null;
    oldPageUrl: string | null;
    pageUrl: string | null;
    /** Whether the public catalog shows something else now: the listing was or is shown in it. */
    catalogChanged: boolean;
}

/**
 * `prior` locks the row as it was, if it's still the version the sync read: a listing whose
 * fields were saved meanwhile is left for its own save's sync. (Not named `old`, which
 * `RETURNING` reserves.)
 */
const PRIOR = `prior AS (
    SELECT id, snapshot, page_url, state FROM release_listings
    WHERE id = $1 AND updated_at = $2::timestamptz
    FOR UPDATE
)`;

/** Whether the catalog view shows a listing with these columns: it has a state and isn't hidden. */
function shown(row: string): string {
    return `(${row}.state IS NOT NULL AND NOT l.hidden)`;
}

const RETURNING = `RETURNING prior.snapshot IS DISTINCT FROM l.snapshot AS "snapshotChanged",
              prior.state AS "oldState", l.state,
              prior.page_url AS "oldPageUrl", l.page_url AS "pageUrl",
              (${shown('prior')} OR ${shown('l')})
                  AND (prior.snapshot IS DISTINCT FROM l.snapshot
                       OR prior.page_url IS DISTINCT FROM l.page_url
                       OR prior.state IS DISTINCT FROM l.state) AS "catalogChanged"`;

/** Stores a successful sync: the snapshot, page URL and state, with the error cleared. */
export async function writeSyncSuccess(
    db: Client,
    listing: Pick<DueListing, 'id' | 'updatedAt'>,
    result: {
        snapshot: Record<string, unknown>;
        pageUrl: string;
        state: ListingState;
    },
): Promise<SyncWrite | null> {
    const { rows } = await db.query<SyncWrite>({
        text: `WITH ${PRIOR}
               UPDATE release_listings l
               SET snapshot = $3::jsonb, page_url = $4, state = $5,
                   synced_at = now(), sync_error = NULL
               FROM prior
               WHERE l.id = prior.id
               ${RETURNING}`,
        values: [
            listing.id,
            listing.updatedAt,
            JSON.stringify(result.snapshot),
            result.pageUrl,
            result.state,
        ],
    });
    return rows[0] ?? null;
}

/** What a failed sync leaves on the listing. */
export interface SyncFailure {
    message: string;
    /** `missing` when the platform answered not found, `error` for any other failure. */
    state: Extract<ListingState, 'missing' | 'error'>;
    /**
     * The page URL the registry gives from the fields alone, or null when they don't parse. Stored
     * only when the listing has no page URL yet.
     */
    pageUrl: string | null;
}

/**
 * Stores a failed sync: the error and the state, keeping the last snapshot so an outage doesn't
 * empty the catalog. A listing never synced gets the state too, with no snapshot, and its page
 * URL filled in if it has none.
 */
export async function writeSyncFailure(
    db: Client,
    listing: Pick<DueListing, 'id' | 'updatedAt'>,
    failure: SyncFailure,
): Promise<SyncWrite | null> {
    const { rows } = await db.query<SyncWrite>({
        text: `WITH ${PRIOR}
               UPDATE release_listings l
               SET sync_error = $3, synced_at = now(), state = $4,
                   page_url = COALESCE(l.page_url, $5::text)
               FROM prior
               WHERE l.id = prior.id
               ${RETURNING}`,
        values: [
            listing.id,
            listing.updatedAt,
            failure.message.slice(0, SYNC_ERROR_MAX_LENGTH),
            failure.state,
            failure.pageUrl,
        ],
    });
    return rows[0] ?? null;
}

// region Panel
/** One `release_listings` row `l` as a {@link ReleaseListingResponse}. */
const listingJson = `jsonb_build_object(
    'id', l.id,
    'platform', l.platform,
    'fields', l.fields,
    'identity', l.identity,
    'snapshot', l.snapshot,
    'pageUrl', l.page_url,
    'state', l.state,
    'syncedAt', l.synced_at,
    'syncError', l.sync_error,
    'hidden', l.hidden,
    'perReleaseVersions', l.per_release_versions,
    'versionScheme', l.version_scheme,
    'displayOrder', l.display_order,
    'updatedAt', l.updated_at
)`;

/** Lists a project's listings in display order. */
export async function listListings(
    db: Client,
    projectId: string,
): Promise<ReleaseListingResponse[]> {
    const { rows } = await db.query<{ listing: ReleaseListingResponse }>({
        text: `SELECT ${listingJson} AS listing FROM release_listings l
               WHERE l.project_id = $1 ORDER BY l.display_order`,
        values: [projectId],
    });
    return rows.map((row) => row.listing);
}

/**
 * Loads one listing of a project. `null` when the project has none with that id.
 *
 * @return The listing, and its row version as text so it keeps its microseconds, which the sync
 *     writes check.
 */
export async function getListing(
    db: Client,
    projectId: string,
    id: string,
): Promise<{ listing: ReleaseListingResponse; updatedAt: string } | null> {
    const { rows } = await db.query<{
        listing: ReleaseListingResponse;
        updatedAt: string;
    }>({
        text: `SELECT ${listingJson} AS listing, l.updated_at::text AS "updatedAt"
               FROM release_listings l
               WHERE l.project_id = $1 AND l.id = $2`,
        values: [projectId, id],
    });
    return rows[0] ?? null;
}

/**
 * Locks one listing's row until the transaction ends, so two edits of it run one after the
 * other, and loads it.
 *
 * @param updatedAt The row version the panel loaded.
 * @return The listing, and whether `updatedAt` is still its version; `null` when the project has
 *     no listing with the id.
 */
export async function lockListing(
    db: Client,
    projectId: string,
    id: string,
    updatedAt: string,
): Promise<{ listing: ReleaseListingResponse; current: boolean } | null> {
    const { rows } = await db.query<{
        listing: ReleaseListingResponse;
        current: boolean;
    }>({
        text: `SELECT ${listingJson} AS listing, l.updated_at = $3::timestamptz AS current
               FROM release_listings l
               WHERE l.project_id = $1 AND l.id = $2
               FOR UPDATE OF l`,
        values: [projectId, id, updatedAt],
    });
    return rows[0] ?? null;
}

/** What a listing is saved with: the fields and what the save's sync found. */
export interface ListingSave {
    fields: Record<string, unknown>;
    /** The registry's identity of `fields`. */
    identity: string;
    snapshot: Record<string, unknown> | null;
    pageUrl: string | null;
    state: ListingState | null;
    syncError: string | null;
}

/**
 * Adds a listing at the end of the project's display order and marks it synced now. Call it in a
 * transaction, after {@link lockProject}, so two adds can't take the same place.
 *
 * @return The new listing's id.
 */
export async function insertListing(
    db: Client,
    projectId: string,
    row: ListingSave & { platform: string },
): Promise<string> {
    const { rows } = await db.query<{ id: string }>({
        text: `INSERT INTO release_listings
                   (project_id, platform, fields, identity, snapshot, page_url, state,
                    synced_at, sync_error, display_order)
               VALUES ($1, $2, $3::jsonb, $4, $5::jsonb, $6, $7, now(), $8,
                       (SELECT COALESCE(max(display_order) + 1, 0)
                        FROM release_listings WHERE project_id = $1))
               RETURNING id`,
        values: [
            projectId,
            row.platform,
            JSON.stringify(row.fields),
            row.identity,
            row.snapshot === null ? null : JSON.stringify(row.snapshot),
            row.pageUrl,
            row.state,
            row.syncError,
        ],
    });
    return rows[0]!.id;
}

/**
 * Saves a listing's fields with what their sync found (all together, and marks it synced now),
 * and/or its `hidden` switch, `per_release_versions` switch and version scheme. Call it in a
 * transaction, after {@link lockListing}.
 */
export async function updateListing(
    db: Client,
    id: string,
    changes: {
        save?: ListingSave;
        hidden?: boolean;
        perReleaseVersions?: boolean;
        versionScheme?: ListingVersionScheme;
    },
): Promise<void> {
    const sets: string[] = [];
    const values: unknown[] = [id];
    const set = (column: string, value: unknown, cast = '') => {
        values.push(value);
        sets.push(`${column} = $${values.length}${cast}`);
    };
    const { save } = changes;
    if (save) {
        set('fields', JSON.stringify(save.fields), '::jsonb');
        set('identity', save.identity);
        set(
            'snapshot',
            save.snapshot === null ? null : JSON.stringify(save.snapshot),
            '::jsonb',
        );
        set('page_url', save.pageUrl);
        set('state', save.state);
        set('sync_error', save.syncError);
        sets.push('synced_at = now()');
    }
    if (changes.hidden !== undefined) set('hidden', changes.hidden);
    if (changes.perReleaseVersions !== undefined) {
        set('per_release_versions', changes.perReleaseVersions);
    }
    if (changes.versionScheme !== undefined) {
        set('version_scheme', changes.versionScheme);
    }
    if (sets.length === 0) return;
    await db.query({
        text: `UPDATE release_listings SET ${sets.join(', ')} WHERE id = $1`,
        values,
    });
}

/**
 * Puts a project's listings in the order given, which must be all of them. Only listings whose
 * place changes are written, so the others' row versions stay. Call it after
 * {@link lockProject}.
 *
 * @return Whether any listing moved.
 */
export async function orderListings(
    db: Client,
    projectId: string,
    ids: readonly string[],
): Promise<boolean> {
    // Listings swap places, which are unique; checked at commit
    await db.query(
        `SET CONSTRAINTS release_listings_project_id_display_order_key DEFERRED`,
    );
    const { rowCount } = await db.query({
        text: `UPDATE release_listings l
               SET display_order = o.ord - 1
               FROM unnest($2::uuid[]) WITH ORDINALITY AS o (id, ord)
               WHERE l.id = o.id AND l.project_id = $1 AND l.display_order <> o.ord - 1`,
        values: [projectId, ids],
    });
    return (rowCount ?? 0) > 0;
}

/**
 * Removes a listing.
 *
 * @return Whether the catalog showed it (it had a state and wasn't hidden), so its cache needs
 *     purging; `null` when the project has no listing with the id.
 */
export async function deleteListing(
    db: Client,
    projectId: string,
    id: string,
): Promise<boolean | null> {
    const { rows } = await db.query<{ shown: boolean }>({
        text: `DELETE FROM release_listings
               WHERE project_id = $1 AND id = $2
               RETURNING (state IS NOT NULL AND NOT hidden) AS shown`,
        values: [projectId, id],
    });
    return rows[0]?.shown ?? null;
}

/**
 * Which of `branchKeys` a JetBrains Marketplace listing of the project maps to a channel (they
 * are keys of its `fields.channels`), in alphabetical order.
 */
export async function mappedBranchKeys(
    db: Client,
    projectId: string,
    branchKeys: readonly string[],
): Promise<string[]> {
    const { rows } = await db.query<{ key: string }>({
        text: `SELECT DISTINCT k AS key
               FROM release_listings l,
                    LATERAL jsonb_object_keys(
                        CASE WHEN jsonb_typeof(l.fields -> 'channels') = 'object'
                             THEN l.fields -> 'channels' ELSE '{}'::jsonb END) AS k
               WHERE l.project_id = $1 AND l.platform = 'jetbrains-marketplace'
                 AND k = ANY ($2::text[])
               ORDER BY k`,
        values: [projectId, branchKeys],
    });
    return rows.map((row) => row.key);
}
// endregion
