import type {
    BlenderSnapshot,
    JetBrainsSnapshot,
    ListingState,
} from '@sedaia/types/api/v2/responses';
import type {
    ListingFieldSpec,
    ListingPlatform,
    ReleaseListingDetail,
} from '~/types';
import { moveRow } from './form';

/** What the state chip says, by listing state. */
export const LISTING_STATE_NAMES: Record<ListingState, string> = {
    live: 'Live',
    pending: 'Pending approval',
    unavailable: 'Unavailable',
    missing: 'Missing',
    error: 'Error',
};

/** The state chip's text; a listing that hasn't synced yet has no state. */
export function listingStateName(state: ListingState | null): string {
    return state === null ? 'Not synced' : LISTING_STATE_NAMES[state];
}

/** The platform's name from `GET /platforms`, or its registry key when it isn't listed. */
export function platformName(
    platforms: readonly Pick<ListingPlatform, 'key' | 'name'>[],
    key: string,
): string {
    return platforms.find((platform) => platform.key === key)?.name ?? key;
}

/** The listing ids in their new order after moving the one at `index`, or `undefined` past either end. */
export function moveListing(
    listings: readonly Pick<ReleaseListingDetail, 'id'>[],
    index: number,
    delta: -1 | 1,
): string[] | undefined {
    return moveRow(listings, index, delta)?.map((listing) => listing.id);
}

// region Channel map
/** One saved project branch in a JetBrains listing's channel map. */
export interface ChannelRow {
    branch: string;
    /** Whether the branch is in the map. */
    publish: boolean;
    /** The Marketplace channel; blank is the default channel. */
    channel: string;
}

/** A row for each branch, checked and filled in where `map` has the branch. */
export function channelRows(
    branches: readonly string[],
    map: unknown,
): ChannelRow[] {
    const channels =
        typeof map === 'object' && map !== null
            ? (map as Record<string, unknown>)
            : {};
    return branches.map((branch) => {
        const mapped = Object.hasOwn(channels, branch);
        const channel = channels[branch];
        return {
            branch,
            publish: mapped,
            channel: mapped && typeof channel === 'string' ? channel : '',
        };
    });
}

/** The map of the checked rows; a blank channel is sent as `""`, the default channel. */
export function channelMap(
    rows: readonly ChannelRow[],
): Record<string, string> {
    return Object.fromEntries(
        rows
            .filter((row) => row.publish)
            .map((row) => [row.branch, row.channel.trim()]),
    );
}
// endregion

// region Form
/** A listing's fields as the form holds them: text inputs by field, channel rows by field. */
export interface ListingForm {
    texts: Record<string, string>;
    maps: Record<string, ChannelRow[]>;
}

type Specs = Record<string, ListingFieldSpec>;

/** The form for `fields`, with a field for each of `specs` and a channel row for each branch. */
export function listingForm(
    specs: Specs,
    fields: Record<string, unknown> | undefined,
    branches: readonly string[],
): ListingForm {
    const form: ListingForm = { texts: {}, maps: {} };
    for (const [name, spec] of Object.entries(specs)) {
        const value = fields?.[name];
        if (spec.kind === 'branch-map') {
            form.maps[name] = channelRows(branches, value);
        } else {
            form.texts[name] = typeof value === 'string' ? value : '';
        }
    }
    return form;
}

/**
 * The fields the form sends: trimmed texts, leaving out an optional one that's blank, and each
 * channel map, left out while no branch is checked.
 */
export function listingFields(
    specs: Specs,
    form: ListingForm,
): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    for (const [name, spec] of Object.entries(specs)) {
        if (spec.kind === 'branch-map') {
            const map = channelMap(form.maps[name] ?? []);
            if (Object.keys(map).length > 0) fields[name] = map;
        } else {
            const text = (form.texts[name] ?? '').trim();
            if (text !== '' || spec.required) fields[name] = text;
        }
    }
    return fields;
}

/** Whether the form would send other fields than the listing has saved. */
export function listingChanged(
    specs: Specs,
    saved: ListingForm,
    form: ListingForm,
): boolean {
    return (
        JSON.stringify(listingFields(specs, saved)) !==
        JSON.stringify(listingFields(specs, form))
    );
}
// endregion

/** What a sync found, to show beside a listing: the name and the newest version, if any. */
export interface SyncedSummary {
    name: string;
    /** The newest version, with its channel when it isn't the default one. */
    version: string | null;
}

/** The synced name and version from the listing's snapshot, or `undefined` before a sync worked. */
export function syncedSummary(
    listing: Pick<ReleaseListingDetail, 'platform' | 'snapshot'>,
): SyncedSummary | undefined {
    const snapshot = listing.snapshot;
    if (snapshot === null) return undefined;
    switch (listing.platform) {
        case 'jetbrains-marketplace': {
            const { name, updates } = snapshot as unknown as JetBrainsSnapshot;
            const newest = updates[0];
            return {
                name,
                version: newest
                    ? newest.channel === ''
                        ? newest.version
                        : `${newest.version} (${newest.channel})`
                    : null,
            };
        }
        case 'blender-extensions': {
            const { name, archives } = snapshot as unknown as BlenderSnapshot;
            return { name, version: archives[0]?.version ?? null };
        }
        default:
            return undefined;
    }
}
