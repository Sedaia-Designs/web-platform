import type {
    SnapshotListingState,
    MarketplacePlatformKey,
} from '@sedaia/types/api/v2/responses';
import type { z } from 'zod';

/** How the admin panel shows one field of a platform's listing form. */
export interface FieldSpec {
    label: string;
    help?: string;
    placeholder?: string;
    /** `text` is one input; `branch-map` maps each of the project's branches to a value. */
    kind: 'text' | 'branch-map';
    required: boolean;
}

/**
 * One marketplace platform: its field and snapshot schemas, and the pure rules the API, the
 * admin panel and the sites share. Fetching from the platform stays in the API.
 */
export interface PlatformDefinition<
    Key extends MarketplacePlatformKey,
    Fields extends z.ZodType,
    Snapshot extends z.ZodType,
> {
    key: Key;
    /** Shown name, e.g. `JetBrains Marketplace`. */
    name: string;
    /** The platform's home page, e.g. `https://plugins.jetbrains.com/`. */
    domain: string;
    /** What the admin enters. */
    fields: Fields;
    /** Drives the panel's form, one entry per field. */
    fieldSpecs: Record<keyof z.output<Fields> & string, FieldSpec>;
    /** What a sync stores. */
    snapshot: Snapshot;
    /** Origins the platform's official embed loads scripts and frames from, for the sites' CSP. */
    embedOrigins: readonly string[];
    /** The value no two listings of the platform may share, e.g. the plugin id. */
    identity(fields: z.output<Fields>): string;
    /** The listing's page on the platform; without a snapshot, the best guess from the fields. */
    pageUrl(
        fields: z.output<Fields>,
        snapshot?: z.output<Snapshot> | null,
    ): string;
    /** What the snapshot says; `missing` and `error` come from a failed sync, not from here. */
    state(snapshot: z.output<Snapshot>): SnapshotListingState;
}

/** Turns an epoch in milliseconds into a UTC `YYYY-MM-DD` date. */
export function utcDate(milliseconds: number): string {
    return new Date(milliseconds).toISOString().slice(0, 10);
}
