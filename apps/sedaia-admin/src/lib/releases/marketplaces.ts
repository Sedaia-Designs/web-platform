import type { JetBrainsSnapshot } from '@sedaia/types/api/v2/responses';
import type { ReleaseListingDetail, ReleaseSummary } from '~/types';

/** A marketplace that has published a release's version. */
export interface MarketplaceVersion {
    /** The listing's id, unique within a release's badges. */
    listingId: string;
    /** The platform's name, or its key when the registry no longer names it. */
    name: string;
    /** The version's own page on the marketplace. */
    pageUrl: string;
    /** The marketplace channel it was published to; `''` is the default channel. */
    channel: string;
}

/**
 * The marketplaces whose last synced snapshot lists the release's version on its branch.
 *
 * Only JetBrains Marketplace snapshots record versions per branch (its approved, listed updates,
 * each with the branch its channel is mapped from). A Blender Extensions listing is left out: its
 * version is the extension's own, which needn't be the project's (Sakura Character Rig's listing
 * is the bundled add-on). A listing the platform no longer offers (`unavailable` or `missing`)
 * shows nothing; one whose last sync failed (`error`) keeps its last snapshot.
 */
export function marketplaceVersions(
    listings: readonly ReleaseListingDetail[],
    release: Pick<ReleaseSummary, 'branchKey' | 'version'>,
): MarketplaceVersion[] {
    const found: MarketplaceVersion[] = [];
    for (const listing of listings) {
        if (listing.snapshot === null) continue;
        if (listing.state === 'unavailable' || listing.state === 'missing')
            continue;
        if (listing.platform !== 'jetbrains-marketplace') continue;
        const { updates } = listing.snapshot as unknown as JetBrainsSnapshot;
        const update = updates.find(
            (u) =>
                u.branchKey === release.branchKey &&
                u.version === release.version,
        );
        if (update) {
            found.push({
                listingId: listing.id,
                name: listing.name ?? listing.platform,
                pageUrl: update.pageUrl,
                channel: update.channel,
            });
        }
    }
    return found;
}
