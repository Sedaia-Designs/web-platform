// region Imports
import { parseListingFields } from '@sedaia/lib';
import type { ListingSyncResult } from './fetch';
import { type BlenderListing, syncBlenderListings } from './blender';
import { type JetBrainsListing, syncJetBrainsListings } from './jetbrains';
// endregion

/** A listing as stored, before its fields are checked against the registry. */
export interface StoredListing {
    id: string;
    platform: string;
    fields: unknown;
    /** The project's branch keys in display order. */
    branchKeys: readonly string[];
}

/**
 * Syncs listings of any platform: each platform's sync gets its own listings at once, so Blender
 * fetches its listing once for all of them. A listing whose platform has left the registry, or
 * whose stored fields no longer parse, fails without a fetch.
 *
 * @return Each listing's result, by listing id.
 */
export async function syncListings(
    listings: readonly StoredListing[],
): Promise<Map<string, ListingSyncResult>> {
    const results = new Map<string, ListingSyncResult>();
    const jetBrains: JetBrainsListing[] = [];
    const blender: BlenderListing[] = [];

    for (const { id, platform, fields, branchKeys } of listings) {
        const parsed = parseListingFields(platform, fields);
        if (!parsed.success) {
            results.set(id, {
                ok: false,
                reason: parsed.error,
                message: parsed.issues.join('; '),
            });
            continue;
        }
        const { listing } = parsed;
        switch (listing.platform) {
            case 'jetbrains-marketplace':
                jetBrains.push({ id, fields: listing.fields, branchKeys });
                break;
            case 'blender-extensions':
                blender.push({ id, fields: listing.fields });
                break;
        }
    }

    const synced = await Promise.all([
        syncJetBrainsListings(jetBrains),
        syncBlenderListings(blender),
    ]);
    for (const platformResults of synced) {
        for (const [id, result] of platformResults) results.set(id, result);
    }
    return results;
}
