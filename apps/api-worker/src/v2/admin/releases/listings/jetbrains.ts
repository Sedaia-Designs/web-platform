// region Imports
import {
    jetBrainsChannelMap,
    jetBrainsChannelsApiUrl,
    jetBrainsChannelsResponseSchema,
    jetBrainsMarketplace,
    jetBrainsPluginApiUrl,
    jetBrainsPluginResponseSchema,
    jetBrainsSnapshot,
    jetBrainsUnknownChannels,
    jetBrainsUpdatesApiUrl,
    jetBrainsUpdatesResponseSchema,
    type JetBrainsUpdateResponse,
} from '@sedaia/lib';
import type { JetBrainsFields } from '@sedaia/types/api/v2/responses';
import {
    fetchPlatformJson,
    ListingSyncError,
    syncFailure,
    type ListingSyncResult,
} from './fetch';
// endregion

/** A JetBrains Marketplace listing as the sync reads it. */
export interface JetBrainsListing {
    id: string;
    fields: JetBrainsFields;
    /** The project's branch keys in display order, for the default channel map. */
    branchKeys: readonly string[];
}

/**
 * Syncs each JetBrains Marketplace listing in turn: the plugin's details, its channels, then the
 * updates of each mapped channel. A 404 for the plugin means it's gone from the Marketplace.
 *
 * @return Each listing's result, by listing id.
 */
export async function syncJetBrainsListings(
    listings: readonly JetBrainsListing[],
): Promise<Map<string, ListingSyncResult>> {
    const results = new Map<string, ListingSyncResult>();
    for (const listing of listings) {
        try {
            results.set(listing.id, await syncOne(listing));
        } catch (error) {
            results.set(listing.id, syncFailure(error));
        }
    }
    return results;
}

async function syncOne({
    fields,
    branchKeys,
}: JetBrainsListing): Promise<ListingSyncResult> {
    const plugin = await fetchPlatformJson(
        jetBrainsPluginApiUrl(fields.pluginId),
        jetBrainsPluginResponseSchema,
    );
    if (fields.xmlId !== undefined && fields.xmlId !== plugin.xmlId) {
        throw new ListingSyncError(
            'xml_id_mismatch',
            `Plugin ${fields.pluginId} has the XML id ${plugin.xmlId}, not ${fields.xmlId}`,
        );
    }

    const channels = await fetchPlatformJson(
        jetBrainsChannelsApiUrl(fields.pluginId),
        jetBrainsChannelsResponseSchema,
    );
    const channelMap = jetBrainsChannelMap(fields, branchKeys);
    const unknown = jetBrainsUnknownChannels(channelMap, channels);
    if (unknown.length > 0) {
        throw new ListingSyncError(
            'unknown_channels',
            `Plugin ${fields.pluginId} has no channel ${unknown.join(', ')}`,
        );
    }

    const updates: Record<string, JetBrainsUpdateResponse[]> = {};
    for (const channel of new Set(Object.values(channelMap))) {
        updates[channel] = await fetchPlatformJson(
            jetBrainsUpdatesApiUrl(fields.pluginId, channel),
            jetBrainsUpdatesResponseSchema,
        );
    }

    const snapshot = jetBrainsSnapshot(channelMap, {
        plugin,
        channels,
        updates,
    });
    return {
        ok: true,
        snapshot: { ...snapshot },
        pageUrl: jetBrainsMarketplace.pageUrl(fields, snapshot),
        state: jetBrainsMarketplace.state(snapshot),
    };
}
