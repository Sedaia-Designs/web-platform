import type { ListingVersionScheme, ReleaseListingVersion } from './types';
import { VERSION_PATTERN } from './versions';

/**
 * Checks of the listing versions a release write sends: which listings may take one, and what a
 * version must look like. See `ReleaseSummary.listingVersions`.
 */

/** A project's listing as a version is checked against it. */
export interface VersionedListing {
    id: string;
    perReleaseVersions: boolean;
    versionScheme: ListingVersionScheme;
}

/** The outcome of {@link checkListingVersions}. */
export type CheckedListingVersions =
    | { ok: true; versions: ReleaseListingVersion[] }
    | { ok: false; message: string };

/**
 * Checks the versions sent for a release against its project's listings. Each must be of a
 * listing of the project that has its own versions per release, once; a version of a listing
 * whose scheme is `semver` must be full semver. A blank version is dropped: it removes the
 * listing's entry. The format is checked by the request schema (no spaces, at most 64 characters).
 *
 * @param sent The versions as sent, already trimmed.
 * @return The versions to record, in listing id order, or why they were refused.
 */
export function checkListingVersions(
    sent: readonly ReleaseListingVersion[],
    listings: readonly VersionedListing[],
): CheckedListingVersions {
    const byId = new Map(listings.map((listing) => [listing.id, listing]));
    const seen = new Set<string>();
    const versions: ReleaseListingVersion[] = [];
    for (const [index, entry] of sent.entries()) {
        const where = `listingVersions.${index}`;
        const listing = byId.get(entry.listingId);
        if (!listing) {
            return {
                ok: false,
                message: `${where}.listingId: No listing of this project has that id`,
            };
        }
        if (seen.has(entry.listingId)) {
            return {
                ok: false,
                message: `${where}.listingId: Each listing can appear once`,
            };
        }
        seen.add(entry.listingId);
        if (!listing.perReleaseVersions) {
            return {
                ok: false,
                message: `${where}.listingId: This listing's versions aren't set on each release`,
            };
        }
        if (entry.version === '') continue;
        if (
            listing.versionScheme === 'semver' &&
            !VERSION_PATTERN.test(entry.version)
        ) {
            return {
                ok: false,
                message: `${where}.version: Must be a version like 3.1.0 or 4.0.0-alpha.1: three numbers without leading zeros, and an optional prerelease`,
            };
        }
        versions.push({ listingId: entry.listingId, version: entry.version });
    }
    return {
        ok: true,
        versions: versions.sort((a, b) =>
            a.listingId.localeCompare(b.listingId),
        ),
    };
}

/**
 * Whether two sets of listing versions differ, ignoring order.
 */
export function listingVersionsDiffer(
    before: readonly ReleaseListingVersion[],
    after: readonly ReleaseListingVersion[],
): boolean {
    const key = (v: ReleaseListingVersion) => `${v.listingId} ${v.version}`;
    const old = new Set(before.map(key));
    return (
        before.length !== after.length || after.some((v) => !old.has(key(v)))
    );
}
