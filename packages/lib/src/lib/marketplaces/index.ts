import type {
    MarketplaceListingData,
    MarketplacePlatformKey,
    SnapshotListingState,
} from '@sedaia/types/api/v2/responses';
import { blenderExtensions } from './blender.js';
import { jetBrainsMarketplace } from './jetbrains.js';
import type { FieldSpec } from './platform.js';

export * from './blender.js';
export * from './jetbrains.js';
export type { FieldSpec, PlatformDefinition } from './platform.js';

/**
 * Every marketplace platform, by key. Adding a platform means adding its module here; the
 * routes, the panel form and the sites' CSP follow from the registry.
 */
export const marketplacePlatforms = {
    'jetbrains-marketplace': jetBrainsMarketplace,
    'blender-extensions': blenderExtensions,
} as const satisfies { [Key in MarketplacePlatformKey]: { key: Key } };

export function isMarketplacePlatform(
    key: string,
): key is MarketplacePlatformKey {
    return Object.hasOwn(marketplacePlatforms, key);
}

/** A platform as `GET /v2/admin/releases/platforms` lists it, for the panel's form. */
export interface MarketplacePlatformSummary {
    key: MarketplacePlatformKey;
    name: string;
    domain: string;
    fieldSpecs: Record<string, FieldSpec>;
}

export function marketplacePlatformSummaries(): MarketplacePlatformSummary[] {
    return Object.values(marketplacePlatforms).map(
        ({ key, name, domain, fieldSpecs }) => ({
            key,
            name,
            domain,
            fieldSpecs,
        }),
    );
}

/** Every origin the platforms' official embeds load from, for the sites' CSP. */
export function marketplaceEmbedOrigins(): string[] {
    return [
        ...new Set(
            Object.values(marketplacePlatforms).flatMap(
                (platform) => platform.embedOrigins,
            ),
        ),
    ];
}

/** A listing's platform and fields, without its snapshot. */
export type MarketplaceListingInput =
    MarketplaceListingData extends infer Listing
        ? Listing extends MarketplaceListingData
            ? Omit<Listing, 'snapshot'>
            : never
        : never;

export type ListingFieldsResult =
    | { success: true; listing: MarketplaceListingInput }
    | {
          success: false;
          error: 'unknown_platform' | 'invalid_fields';
          issues: string[];
      };

/** Checks a listing's fields against its platform, for the API before any write. */
export function parseListingFields(
    platform: string,
    fields: unknown,
): ListingFieldsResult {
    if (!isMarketplacePlatform(platform)) {
        return {
            success: false,
            error: 'unknown_platform',
            issues: [`Unknown platform: ${platform}`],
        };
    }
    const result = marketplacePlatforms[platform].fields.safeParse(fields);
    if (!result.success) {
        return {
            success: false,
            error: 'invalid_fields',
            issues: result.error.issues.map(
                (issue) =>
                    `${issue.path.join('.') || 'fields'}: ${issue.message}`,
            ),
        };
    }
    return {
        success: true,
        listing: { platform, fields: result.data } as MarketplaceListingInput,
    };
}

/** The listing's identity, which no two listings of a platform may share. */
export function listingIdentity(listing: MarketplaceListingInput): string {
    switch (listing.platform) {
        case 'jetbrains-marketplace':
            return jetBrainsMarketplace.identity(listing.fields);
        case 'blender-extensions':
            return blenderExtensions.identity(listing.fields);
    }
}

/** The listing's page on its platform. */
export function listingPageUrl(listing: MarketplaceListingData): string {
    switch (listing.platform) {
        case 'jetbrains-marketplace':
            return jetBrainsMarketplace.pageUrl(
                listing.fields,
                listing.snapshot,
            );
        case 'blender-extensions':
            return blenderExtensions.pageUrl(listing.fields, listing.snapshot);
    }
}

/** What the listing's snapshot says, or null before its first sync. */
export function listingState(
    listing: MarketplaceListingData,
): SnapshotListingState | null {
    if (!listing.snapshot) return null;
    switch (listing.platform) {
        case 'jetbrains-marketplace':
            return jetBrainsMarketplace.state(listing.snapshot);
        case 'blender-extensions':
            return blenderExtensions.state(listing.snapshot);
    }
}
