// region Imports
import {
    jetBrainsUnknownBranches,
    listingIdentity,
    listingPageUrl,
    parseListingFields,
    type MarketplaceListingInput,
} from '@sedaia/lib';
import type { MarketplaceListingData } from '@sedaia/types/api/v2/responses';
import type { ListingSyncResult } from './fetch';
import { SYNC_ERROR_MAX_LENGTH, type ListingSave } from './sql';
// endregion

/**
 * What the listing routes work out before they save: the page URL a failed listing keeps, the
 * checks on fields, and what a sync result turns into.
 */

/**
 * The page URL the registry gives from a listing's stored fields alone, for one that failed
 * before any snapshot. Null when the platform or the fields don't pass the registry.
 */
export function pageUrlFromFields(
    platform: string,
    fields: unknown,
): string | null {
    const parsed = parseListingFields(platform, fields);
    if (!parsed.success) return null;
    return listingPageUrl({
        ...parsed.listing,
        snapshot: null,
    } as MarketplaceListingData);
}

/** The outcome of {@link checkListingFields}. */
export type FieldsCheck =
    | { ok: true; listing: MarketplaceListingInput; identity: string }
    | {
          ok: false;
          /** The audit entry's `reason`. */
          reason: 'unknown_platform' | 'invalid_fields' | 'unknown_branches';
          message: string;
      };

/**
 * Checks fields against the registry, and a JetBrains listing's channel map against the
 * project's branches, before anything is fetched.
 */
export function checkListingFields(
    platform: string,
    fields: unknown,
    branchKeys: readonly string[],
): FieldsCheck {
    const parsed = parseListingFields(platform, fields);
    if (!parsed.success) {
        return {
            ok: false,
            reason: parsed.error,
            message: parsed.issues.join('; '),
        };
    }
    const { listing } = parsed;
    if (listing.platform === 'jetbrains-marketplace') {
        const unknown = jetBrainsUnknownBranches(
            listing.fields.channels ?? {},
            branchKeys,
        );
        if (unknown.length > 0) {
            return {
                ok: false,
                reason: 'unknown_branches',
                message: `channels: This project has no branch ${unknown.map((key) => `"${key}"`).join(', ')}`,
            };
        }
    }
    return { ok: true, listing, identity: listingIdentity(listing) };
}

/**
 * What a listing is saved with after its save's sync: the snapshot on success (a JetBrains
 * listing without an `xmlId` takes the plugin's), or state `error` with no snapshot and the
 * message on any failure, with the page URL the fields give.
 */
export function listingSaveFor(
    listing: MarketplaceListingInput,
    identity: string,
    result: ListingSyncResult,
): ListingSave {
    if (!result.ok) {
        return {
            fields: { ...listing.fields },
            identity,
            snapshot: null,
            pageUrl: pageUrlFromFields(listing.platform, listing.fields),
            state: 'error',
            syncError: result.message.slice(0, SYNC_ERROR_MAX_LENGTH),
        };
    }
    let fields: Record<string, unknown> = { ...listing.fields };
    const { xmlId } = result.snapshot;
    if (
        listing.platform === 'jetbrains-marketplace' &&
        listing.fields.xmlId === undefined &&
        typeof xmlId === 'string'
    ) {
        fields = { ...fields, xmlId };
    }
    return {
        fields,
        identity,
        snapshot: result.snapshot,
        pageUrl: result.pageUrl,
        state: result.state,
        syncError: null,
    };
}
