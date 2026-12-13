import type {
    JetBrainsFields,
    JetBrainsSnapshot,
    JetBrainsUpdate,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import { type PlatformDefinition, utcDate } from './platform.js';

const ORIGIN = 'https://plugins.jetbrains.com';

// region Fields and snapshot
/** A Marketplace channel name; `""` is the default channel. */
const channelName = z.string().regex(/^[A-Za-z0-9._-]*$/);

export const jetBrainsFieldsSchema = z.strictObject({
    pluginId: z
        .string()
        .trim()
        .regex(/^[1-9][0-9]*$/),
    xmlId: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9._-]+$/)
        .optional(),
    channels: z.record(z.string().regex(/^[a-z]+$/), channelName).optional(),
}) satisfies z.ZodType<JetBrainsFields>;

const jetBrainsUpdateSchema = z.strictObject({
    updateId: z.number().int().positive(),
    version: z.string(),
    channel: channelName,
    branchKey: z.string(),
    date: z.iso.date(),
    since: z.string(),
    until: z.string().nullable(),
    sizeBytes: z.number().int().nonnegative(),
    downloads: z.number().int().nonnegative(),
    pageUrl: z.url(),
    downloadUrl: z.url(),
}) satisfies z.ZodType<JetBrainsUpdate>;

export const jetBrainsSnapshotSchema = z.strictObject({
    pageUrl: z.url(),
    xmlId: z.string(),
    name: z.string(),
    approved: z.boolean(),
    hidden: z.boolean(),
    blocked: z.boolean(),
    downloads: z.number().int().nonnegative(),
    channels: z.array(channelName),
    updates: z.array(jetBrainsUpdateSchema),
}) satisfies z.ZodType<JetBrainsSnapshot>;
// endregion

// region Platform responses
/** `GET /api/plugins/{id}`, only the fields a sync reads. */
export const jetBrainsPluginResponseSchema = z.object({
    id: z.number().int(),
    name: z.string(),
    link: z.string().startsWith('/'),
    xmlId: z.string(),
    approve: z.boolean(),
    isHidden: z.boolean(),
    isBlocked: z.boolean(),
    downloads: z.number().int(),
});

/** `GET /api/plugins/{id}/channels`: the named channels; the default one isn't listed. */
export const jetBrainsChannelsResponseSchema = z.array(z.string());

/** One entry of `GET /api/plugins/{id}/updates?channel=`, or `GET /api/updates/{updateId}`. */
export const jetBrainsUpdateResponseSchema = z.object({
    id: z.number().int(),
    pluginId: z.number().int(),
    version: z.string(),
    channel: z.string(),
    approve: z.boolean(),
    listed: z.boolean(),
    hidden: z.boolean(),
    /** Epoch milliseconds, sent as a string. */
    cdate: z.union([z.string().regex(/^[0-9]+$/), z.number().int()]),
    since: z.string(),
    until: z.string(),
    size: z.number().int(),
    downloads: z.number().int(),
    link: z.string().startsWith('/'),
});

export const jetBrainsUpdatesResponseSchema = z.array(
    jetBrainsUpdateResponseSchema,
);

export type JetBrainsPluginResponse = z.output<
    typeof jetBrainsPluginResponseSchema
>;
export type JetBrainsUpdateResponse = z.output<
    typeof jetBrainsUpdateResponseSchema
>;
// endregion

// region Rules
/** URL of the plugin's details: `/api/plugins/{id}`. */
export function jetBrainsPluginApiUrl(pluginId: string): string {
    return `${ORIGIN}/api/plugins/${pluginId}`;
}

/** URL of the plugin's named channels. */
export function jetBrainsChannelsApiUrl(pluginId: string): string {
    return `${ORIGIN}/api/plugins/${pluginId}/channels`;
}

/** URL of a channel's approved, listed updates, newest first. */
export function jetBrainsUpdatesApiUrl(
    pluginId: string,
    channel: string,
): string {
    return `${ORIGIN}/api/plugins/${pluginId}/updates?channel=${encodeURIComponent(channel)}`;
}

/** Download of one update; works for any update, including one under review. */
export function jetBrainsDownloadUrl(updateId: number): string {
    return `${ORIGIN}/plugin/download?rel=true&updateId=${updateId}`;
}

/**
 * The XML feed a user adds under Settings → Plugins → Manage Plugin Repositories to get a
 * non-default channel's updates.
 */
export function jetBrainsChannelRepositoryUrl(channel: string): string {
    return `${ORIGIN}/plugins/list?channel=${encodeURIComponent(channel)}`;
}

/**
 * The listing's branch → channel map. Left empty, the first of the project's branches maps to
 * the default channel.
 */
export function jetBrainsChannelMap(
    fields: JetBrainsFields,
    branchKeys: readonly string[],
): Record<string, string> {
    if (fields.channels && Object.keys(fields.channels).length > 0) {
        return fields.channels;
    }
    const [first] = branchKeys;
    return first === undefined ? {} : { [first]: '' };
}

/** Mapped branches the project doesn't have. */
export function jetBrainsUnknownBranches(
    channels: Record<string, string>,
    branchKeys: readonly string[],
): string[] {
    return Object.keys(channels).filter((key) => !branchKeys.includes(key));
}

/** Mapped named channels the plugin doesn't have. The default channel is always known. */
export function jetBrainsUnknownChannels(
    channels: Record<string, string>,
    pluginChannels: readonly string[],
): string[] {
    return [
        ...new Set(
            Object.values(channels).filter(
                (channel) =>
                    channel !== '' && !pluginChannels.includes(channel),
            ),
        ),
    ];
}

/** What a sync fetched for one listing. */
export interface JetBrainsResponses {
    plugin: JetBrainsPluginResponse;
    channels: readonly string[];
    /** Each mapped channel's updates, by channel name. */
    updates: Readonly<Record<string, readonly JetBrainsUpdateResponse[]>>;
}

/**
 * Builds a listing's snapshot from what a sync fetched. Only approved, listed updates of the
 * mapped channels are kept, so an update under review never reaches the site.
 */
export function jetBrainsSnapshot(
    channels: Record<string, string>,
    { plugin, channels: pluginChannels, updates }: JetBrainsResponses,
): JetBrainsSnapshot {
    const kept: JetBrainsUpdate[] = [];
    for (const [branchKey, channel] of Object.entries(channels)) {
        for (const update of updates[channel] ?? []) {
            if (!update.approve || !update.listed || update.hidden) continue;
            kept.push({
                updateId: update.id,
                version: update.version,
                channel,
                branchKey,
                date: utcDate(Number(update.cdate)),
                since: update.since,
                until: update.until || null,
                sizeBytes: update.size,
                downloads: update.downloads,
                pageUrl: ORIGIN + update.link,
                downloadUrl: jetBrainsDownloadUrl(update.id),
            });
        }
    }
    kept.sort(
        (a, b) => b.date.localeCompare(a.date) || b.updateId - a.updateId,
    );

    const hasDefault = (updates[''] ?? []).length > 0;
    return {
        pageUrl: ORIGIN + plugin.link,
        xmlId: plugin.xmlId,
        name: plugin.name,
        approved: plugin.approve,
        hidden: plugin.isHidden,
        blocked: plugin.isBlocked,
        downloads: plugin.downloads,
        channels:
            hasDefault && !pluginChannels.includes('')
                ? ['', ...pluginChannels]
                : [...pluginChannels],
        updates: kept,
    };
}
// endregion

export const jetBrainsMarketplace: PlatformDefinition<
    'jetbrains-marketplace',
    typeof jetBrainsFieldsSchema,
    typeof jetBrainsSnapshotSchema
> = {
    key: 'jetbrains-marketplace',
    name: 'JetBrains Marketplace',
    domain: `${ORIGIN}/`,
    fields: jetBrainsFieldsSchema,
    fieldSpecs: {
        pluginId: {
            label: 'Plugin id',
            help: 'The number in the plugin page URL.',
            placeholder: '33424',
            kind: 'text',
            required: true,
        },
        xmlId: {
            label: 'XML id',
            help: 'Filled in by the first sync.',
            placeholder: 'com.example.plugin',
            kind: 'text',
            required: false,
        },
        channels: {
            label: 'Channels',
            help: 'The Marketplace channel each branch publishes to; empty is the default channel. Left empty, the first branch uses the default channel.',
            placeholder: 'dev',
            kind: 'branch-map',
            required: false,
        },
    },
    snapshot: jetBrainsSnapshotSchema,
    embedOrigins: [ORIGIN],
    identity: (fields) => fields.pluginId,
    pageUrl: (fields, snapshot) =>
        snapshot?.pageUrl ?? `${ORIGIN}/plugin/${fields.pluginId}`,
    state: (snapshot) => {
        if (snapshot.hidden || snapshot.blocked) return 'unavailable';
        return snapshot.approved && snapshot.updates.length > 0
            ? 'live'
            : 'pending';
    },
};
