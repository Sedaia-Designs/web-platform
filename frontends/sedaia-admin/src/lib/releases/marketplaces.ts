import type {
    BlenderSnapshot,
    JetBrainsSnapshot,
} from '@sedaia/types/api/v2/responses';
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
 * A release's version of a listing: the version recorded for it when the listing has versions set
 * on each release (none when the release has no entry), otherwise the release's own version.
 */
function listingVersion(
    listing: ReleaseListingDetail,
    release: Pick<ReleaseSummary, 'version' | 'listingVersions'>,
): string | undefined {
    if (!listing.perReleaseVersions) return release.version;
    const version = release.listingVersions.find(
        (v) => v.listingId === listing.id,
    )?.version;
    return version === '' ? undefined : version;
}

/**
 * The marketplaces whose last synced snapshot lists the release's version of the listing: its
 * recorded version when the listing has versions set on each release, otherwise the release's own.
 * A switched-on listing with no recorded version matches nothing.
 *
 * JetBrains Marketplace snapshots record versions per branch (its approved, listed updates, each
 * with the branch its channel is mapped from), so an update must have the version and the
 * release's branch. A Blender Extensions snapshot lists the archives of the extension's current
 * version only, so only a release whose version is that one matches. A listing the platform no
 * longer offers (`unavailable` or `missing`) shows nothing; one whose last sync failed (`error`)
 * keeps its last snapshot.
 */
export function marketplaceVersions(
    listings: readonly ReleaseListingDetail[],
    release: Pick<ReleaseSummary, 'branchKey' | 'version' | 'listingVersions'>,
): MarketplaceVersion[] {
    const found: MarketplaceVersion[] = [];
    for (const listing of listings) {
        if (listing.snapshot === null) continue;
        if (listing.state === 'unavailable' || listing.state === 'missing')
            continue;
        const version = listingVersion(listing, release);
        if (version === undefined) continue;
        const name = listing.name ?? listing.platform;
        if (listing.platform === 'jetbrains-marketplace') {
            const { updates } =
                listing.snapshot as unknown as JetBrainsSnapshot;
            const update = updates.find(
                (u) =>
                    u.branchKey === release.branchKey && u.version === version,
            );
            if (update) {
                found.push({
                    listingId: listing.id,
                    name,
                    pageUrl: update.pageUrl,
                    channel: update.channel,
                });
            }
        } else if (listing.platform === 'blender-extensions') {
            const snapshot = listing.snapshot as unknown as BlenderSnapshot;
            if (snapshot.archives.some((a) => a.version === version)) {
                found.push({
                    listingId: listing.id,
                    name,
                    pageUrl: snapshot.pageUrl,
                    channel: '',
                });
            }
        }
    }
    return found;
}
