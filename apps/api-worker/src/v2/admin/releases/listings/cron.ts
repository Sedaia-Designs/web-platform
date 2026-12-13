// region Imports
import { listingPageUrl, parseListingFields } from '@sedaia/lib';
import type { MarketplaceListingData } from '@sedaia/types/api/v2/responses';
import type { Client } from 'pg';
import { catalogReleasesTag, type PurgeEnv } from '~/lib/cache-purge.ts';
import {
    LISTING_SYNC_BATCH,
    LISTING_SYNC_INTERVAL,
} from '~/v2/admin/constants.ts';
import { cronAudit, purgeAfterRun } from '~/v2/admin/lib/purge.ts';
import {
    listDueListings,
    writeSyncFailure,
    writeSyncSuccess,
    type DueListing,
} from './sql';
import { syncListings } from './sync';
// endregion

/**
 * The page URL the registry gives from a listing's stored fields alone, for one that failed
 * before any snapshot. Null when the platform or the fields don't pass the registry.
 */
function pageUrlFromFields(listing: DueListing): string | null {
    const parsed = parseListingFields(listing.platform, listing.fields);
    if (!parsed.success) return null;
    return listingPageUrl({
        ...parsed.listing,
        snapshot: null,
    } as MarketplaceListingData);
}

/**
 * The cron trigger's listing sync, run by `cleanUp` (`v2/admin/cleanup.ts`) after the purges:
 * listings never synced or last tried `LISTING_SYNC_INTERVAL` ago, up to `LISTING_SYNC_BATCH`.
 * Each result is written on its own; a failure sets the listing's state to `missing` (not
 * found) or `error`; a listing edited meanwhile is skipped, since its save syncs it. Audited as
 * `release_listing.sync` under `cron` for failures and changed snapshots, not for unchanged
 * runs. The catalog tags of projects whose public listings changed are purged once at the end.
 */
export async function syncDueListings(
    db: Client,
    env: PurgeEnv,
): Promise<void> {
    const due = await listDueListings(
        db,
        LISTING_SYNC_INTERVAL,
        LISTING_SYNC_BATCH,
    );
    if (due.length === 0) return;

    const results = await syncListings(due);
    const projects = new Set<string>();
    for (const listing of due) {
        const result = results.get(listing.id);
        if (!result) continue;
        const details = {
            id: listing.id,
            project: listing.projectSlug,
            platform: listing.platform,
            identity: listing.identity,
        };

        if (result.ok) {
            const write = await writeSyncSuccess(db, listing, result);
            if (!write) continue;
            if (write.catalogChanged) projects.add(listing.projectSlug);
            if (!write.snapshotChanged) continue;
            await cronAudit(db, 'release_listing.sync').record('success', {
                ...details,
                state: { old: write.oldState, new: write.state },
                ...(write.oldPageUrl !== write.pageUrl && {
                    pageUrl: { old: write.oldPageUrl, new: write.pageUrl },
                }),
            });
            continue;
        }

        const write = await writeSyncFailure(db, listing, {
            message: result.message,
            state: result.reason === 'not_found' ? 'missing' : 'error',
            pageUrl: pageUrlFromFields(listing),
        });
        if (!write) continue;
        if (write.catalogChanged) projects.add(listing.projectSlug);
        console.error(
            `release_listing.sync: ${listing.platform} ${listing.identity} failed (${result.reason})`,
            result.message,
        );
        await cronAudit(db, 'release_listing.sync').record('failure', {
            ...details,
            reason: result.reason,
            message: result.message,
            ...(write.oldState !== write.state && {
                state: { old: write.oldState, new: write.state },
            }),
        });
    }

    await purgeAfterRun(
        db,
        env,
        [...projects].sort().map(catalogReleasesTag),
        [],
    );
}
