// region Imports
import {
    BLENDER_EXTENSIONS_API_URL,
    blenderExtensions,
    blenderExtensionsResponseSchema,
    blenderSnapshot,
} from '@sedaia/lib';
import type { BlenderFields } from '@sedaia/types/api/v2/responses';
import { ZodError } from 'zod';
import {
    fetchPlatformJson,
    syncFailure,
    type ListingSyncResult,
} from './fetch';
// endregion

/** A Blender Extensions listing as the sync reads it. */
export interface BlenderListing {
    id: string;
    fields: BlenderFields;
}

/**
 * Syncs every Blender Extensions listing from one fetch of the platform's whole listing. An
 * extension that isn't in it, or has no build for the listing's OS, is gone from the platform.
 * An empty listing fails every listing instead, since it means an outage rather than every
 * extension removed.
 *
 * @return Each listing's result, by listing id.
 */
export async function syncBlenderListings(
    listings: readonly BlenderListing[],
): Promise<Map<string, ListingSyncResult>> {
    const results = new Map<string, ListingSyncResult>();
    if (listings.length === 0) return results;

    let response;
    try {
        response = await fetchPlatformJson(
            BLENDER_EXTENSIONS_API_URL,
            blenderExtensionsResponseSchema,
        );
    } catch (error) {
        for (const listing of listings) {
            results.set(listing.id, syncFailure(error));
        }
        return results;
    }

    for (const { id, fields } of listings) {
        if (response.data.length === 0) {
            results.set(id, {
                ok: false,
                reason: 'invalid_response',
                message: `${BLENDER_EXTENSIONS_API_URL} listed no extensions`,
            });
            continue;
        }
        try {
            const snapshot = blenderSnapshot(fields, response);
            results.set(
                id,
                snapshot
                    ? {
                          ok: true,
                          snapshot: { ...snapshot },
                          pageUrl: blenderExtensions.pageUrl(fields, snapshot),
                          state: blenderExtensions.state(snapshot),
                      }
                    : {
                          ok: false,
                          reason: 'not_found',
                          message: fields.platform
                              ? `${fields.extensionId} has no ${fields.platform} build on Blender Extensions`
                              : `${fields.extensionId} isn't on Blender Extensions`,
                      },
            );
        } catch (error) {
            // A row of the listing's extension doesn't parse
            const issue =
                error instanceof ZodError ? error.issues[0] : undefined;
            results.set(
                id,
                issue
                    ? {
                          ok: false,
                          reason: 'invalid_response',
                          message: `${fields.extensionId}'s row has an unexpected shape (${issue.path.join('.')}: ${issue.message})`,
                      }
                    : syncFailure(error),
            );
        }
    }
    return results;
}
