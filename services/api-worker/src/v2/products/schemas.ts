import {
    isMarketplacePlatform,
    listingIdentity,
    marketplacePlatforms,
} from '@sedaia/lib';
import type {
    ProductBranch,
    ProductBuild,
    ProductCatalog,
    ProductListing,
    ProductListingVersion,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';

/** One published build in the `release_catalog` view. */
export const ProductBuildSchema = z.object({
    buildKey: z.string(),
    label: z.string(),
    notes: z.string().nullable(),
    fileName: z.string(),
    path: z.string(),
    sizeBytes: z.number().int(),
    sha256: z.string(),
    contentType: z.string().nullable(),
}) satisfies z.ZodType<ProductBuild>;

/** One version a release records for a listing, as served. */
export const ProductListingVersionSchema = z.object({
    platform: z.enum(['jetbrains-marketplace', 'blender-extensions']),
    identity: z.string(),
    name: z.string(),
    pageUrl: z.string().nullable(),
    version: z.string(),
}) satisfies z.ZodType<ProductListingVersion>;

/**
 * One version a release records for a listing, as the `release_catalog` view stores it: the
 * listing is named by its platform and identity, and {@link ProductCatalogSchema} resolves it.
 */
export const StoredListingVersionSchema = z.object({
    platform: z.string(),
    identity: z.string(),
    version: z.string(),
});

/** One published release in the `release_catalog` view. */
export const ProductReleaseSchema = z.object({
    id: z.string(),
    version: z.string(),
    displayVersion: z.string(),
    major: z.string(),
    productName: z.string(),
    publishDate: z.string().nullable(),
    requiresVersion: z.string().nullable(),
    requiresVersionBasis: z.enum(['stated', 'current at release']).nullable(),
    license: z.string().nullable(),
    gitTag: z.string(),
    changelog: z.string(),
    notes: z.string(),
    labels: z.array(z.enum(['latest', 'recommended', 'lts', 'deprecated'])),
    listingVersions: z.array(ProductListingVersionSchema),
    builds: z.array(ProductBuildSchema),
}) satisfies z.ZodType<ProductRelease>;

export const ProductBranchSchema = z.object({
    key: z.string(),
    prefix: z.string(),
    description: z.string(),
    releases: z.array(ProductReleaseSchema),
}) satisfies z.ZodType<ProductBranch>;

/** A release as the `release_catalog` view stores it, before its listing versions are resolved. */
const StoredReleaseSchema = ProductReleaseSchema.extend({
    listingVersions: z.array(StoredListingVersionSchema),
});

const StoredBranchSchema = ProductBranchSchema.extend({
    releases: z.array(StoredReleaseSchema),
});

/**
 * One marketplace listing as the `release_catalog` view stores it, before the registry checks it.
 * `pageUrl` and `snapshot` are null for an `error` or `missing` listing that has none.
 */
export const StoredListingSchema = z.object({
    platform: z.string(),
    pageUrl: z.string().nullable(),
    state: z.enum(['live', 'pending', 'unavailable', 'missing', 'error']),
    fields: z.unknown(),
    snapshot: z.unknown(),
});

/**
 * Checks a stored listing against its platform in the registry and adds the platform's name and
 * domain. Null when the platform has left the registry or the stored data no longer matches its
 * schemas (a snapshot that's present must parse; only an `error` or `missing` listing may lack a
 * snapshot or page URL), so one stale row drops its listing rather than the project's whole
 * catalog; the next sync rewrites the snapshot.
 */
export function productListing(
    stored: z.output<typeof StoredListingSchema>,
): ProductListing | null {
    if (!isMarketplacePlatform(stored.platform)) return null;
    const platform = marketplacePlatforms[stored.platform];
    const fields = platform.fields.safeParse(stored.fields);
    if (!fields.success) return null;
    const failed = stored.state === 'missing' || stored.state === 'error';
    let snapshot: unknown = null;
    if (stored.snapshot != null) {
        const parsed = platform.snapshot.safeParse(stored.snapshot);
        if (!parsed.success) return null;
        snapshot = parsed.data;
    }
    if (!failed && (snapshot === null || stored.pageUrl === null)) return null;
    return {
        platform: platform.key,
        name: platform.name,
        domain: platform.domain,
        pageUrl: stored.pageUrl,
        state: stored.state,
        fields: fields.data,
        snapshot,
    } as ProductListing;
}

/**
 * Names a listing version after the listing it belongs to: its own name from its snapshot, else
 * its platform's, and its page URL. Null when `listings` has no listing with that platform and
 * identity, such as one {@link productListing} dropped.
 */
function productListingVersion(
    stored: z.output<typeof StoredListingVersionSchema>,
    listings: ReadonlyMap<string, ProductListing>,
): ProductListingVersion | null {
    const listing = listings.get(listingKey(stored.platform, stored.identity));
    if (!listing) return null;
    const own = (listing.snapshot as { name?: unknown } | null)?.name;
    return {
        platform: listing.platform,
        identity: stored.identity,
        name: typeof own === 'string' && own !== '' ? own : listing.name,
        pageUrl: listing.pageUrl,
        version: stored.version,
    };
}

function listingKey(platform: string, identity: string): string {
    return `${platform}\n${identity}`;
}

/** The `data` column of one `release_catalog` row, as `GET /v2/products/{project}` serves it. */
export const ProductCatalogSchema = z
    .object({
        slug: z.string(),
        name: z.string(),
        targetSoftware: z.string().nullable(),
        repositoryUrl: z.string().nullable(),
        branches: z.array(StoredBranchSchema),
        listings: z.array(StoredListingSchema),
    })
    .transform((stored): ProductCatalog => {
        const listings = stored.listings.flatMap(
            (listing) => productListing(listing) ?? [],
        );
        const byIdentity = new Map(
            listings.map((listing) => [
                listingKey(listing.platform, listingIdentity(listing)),
                listing,
            ]),
        );
        return {
            ...stored,
            listings,
            branches: stored.branches.map((branch) => ({
                ...branch,
                releases: branch.releases.map((release) => ({
                    ...release,
                    listingVersions: release.listingVersions.flatMap(
                        (version) =>
                            productListingVersion(version, byIdentity) ?? [],
                    ),
                })),
            })),
        };
    }) satisfies z.ZodType<ProductCatalog>;
