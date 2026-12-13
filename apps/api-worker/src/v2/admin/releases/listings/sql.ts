import type { ListingState } from '@sedaia/types/api/v2/responses';
import type { Client } from 'pg';

/**
 * Queries for marketplace listing syncs. A sync writes only `snapshot`, `page_url`, `state`,
 * `synced_at` and `sync_error`, which the `updated_at` trigger doesn't watch, so it never makes
 * an admin's open form stale.
 */

/** Longest `sync_error` stored; a platform's message past it is cut. */
const SYNC_ERROR_MAX_LENGTH = 500;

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
