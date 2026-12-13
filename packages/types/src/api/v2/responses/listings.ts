/**
 * Listings of a project on outside marketplaces, such as the JetBrains Marketplace or Blender
 * Extensions. The admin enters a listing's `fields`; its `snapshot` is fetched from the
 * platform by the API. The schemas and helpers for each platform are in `@sedaia/lib`.
 */

/** Key of a platform in the marketplace registry of `@sedaia/lib`. */
export type MarketplacePlatformKey =
    'jetbrains-marketplace' | 'blender-extensions';

/**
 * What a snapshot says about a listing, which is all the registry's `state(snapshot)` can
 * answer: `live`, `pending` or `unavailable`.
 */
export type SnapshotListingState = 'live' | 'pending' | 'unavailable';

/**
 * How a listing stands on its platform. `live` shows the install control, `pending` a note that
 * it's waiting for the platform's approval, and `unavailable` a status only. `missing` and
 * `error` come from a failed sync, not from a snapshot: the platform has no such listing, or
 * couldn't be reached or understood. The next successful sync replaces them.
 */
export type ListingState = SnapshotListingState | 'missing' | 'error';

// region JetBrains Marketplace
/** What the admin enters for a JetBrains Marketplace listing. */
export interface JetBrainsFields {
    /** Numeric plugin id, e.g. `33424`, as a string. */
    pluginId: string;
    /** XML id, e.g. `com.sakurasedaia.BlenderDevelopment`; filled in by the first sync. */
    xmlId?: string;
    /**
     * Project branch key → Marketplace channel, `""` being the default channel. A branch left
     * out isn't published to the Marketplace. Left empty, the project's first branch maps to the
     * default channel.
     */
    channels?: Record<string, string>;
}

/** One approved, listed update of a mapped channel. */
export interface JetBrainsUpdate {
    updateId: number;
    version: string;
    /** `""` for the default channel. */
    channel: string;
    /** The project branch the channel is mapped from. */
    branchKey: string;
    /** `YYYY-MM-DD`, in UTC. */
    date: string;
    /** First IDE build supported, e.g. `261.0`. */
    since: string;
    /** Last IDE build supported, or null for no upper bound. */
    until: string | null;
    sizeBytes: number;
    downloads: number;
    pageUrl: string;
    downloadUrl: string;
}

/** What a sync stores for a JetBrains Marketplace listing. */
export interface JetBrainsSnapshot {
    pageUrl: string;
    xmlId: string;
    name: string;
    /** Whether the plugin itself is approved. */
    approved: boolean;
    hidden: boolean;
    blocked: boolean;
    downloads: number;
    /** The plugin's channels, `""` included when the default channel has updates. */
    channels: string[];
    /** Approved, listed updates of the mapped channels, newest first. */
    updates: JetBrainsUpdate[];
}
// endregion

// region Blender Extensions
/** What the admin enters for a Blender Extensions listing. */
export interface BlenderFields {
    /** The manifest id, e.g. `Sakura_Rig_GUI`; case is significant. */
    extensionId: string;
    /**
     * Only for an extension published per OS, e.g. `windows-x64`. Left out, every archive is
     * kept and the site picks one by OS.
     */
    platform?: string;
}

/** One archive of the current version. */
export interface BlenderArchive {
    version: string;
    archiveUrl: string;
    archiveSize: number;
    /** e.g. `sha256:98421bd6…`, as the platform gives it. */
    archiveHash: string;
    /** The OS builds the archive is for; empty means every OS. */
    platforms: string[];
}

/** What a sync stores for a Blender Extensions listing. */
export interface BlenderSnapshot {
    pageUrl: string;
    name: string;
    tagline: string;
    /** `add-on`, `theme` or `asset-library`. */
    type: string;
    blenderVersionMin: string;
    blenderVersionMax: string | null;
    license: string[];
    /** Permission → reason, or null when the extension asks for none. */
    permissions: Record<string, string> | null;
    tags: string[];
    /** Whether the extension is on the platform's blocklist. */
    blocked: boolean;
    archives: BlenderArchive[];
}
// endregion

/** Fields and snapshot of a listing, by platform. */
export type MarketplaceListingData =
    | {
          platform: 'jetbrains-marketplace';
          fields: JetBrainsFields;
          snapshot: JetBrainsSnapshot | null;
      }
    | {
          platform: 'blender-extensions';
          fields: BlenderFields;
          snapshot: BlenderSnapshot | null;
      };

/** What every listing in a {@link ProductListing} carries beside its platform's data. */
export interface ProductListingCommon {
    /** The platform's name, e.g. `JetBrains Marketplace`, from the registry. */
    name: string;
    /** The platform's home page, e.g. `https://plugins.jetbrains.com/`, from the registry. */
    domain: string;
}

/**
 * What a listing's platform data and state go together as: a `live`, `pending` or `unavailable`
 * listing has been synced, so it has a snapshot and a page URL; an `error` or `missing` one may
 * not (saved while its platform was down, or never found), and its page URL may be null when
 * the fields can't give one.
 */
type ProductListingState<Snapshot> =
    | {
          state: SnapshotListingState;
          /** The listing's page on the platform. */
          pageUrl: string;
          snapshot: Snapshot;
      }
    | {
          state: 'missing' | 'error';
          /** Null when it can't be worked out from the fields. */
          pageUrl: string | null;
          /** The last successful sync's, kept through failures; null if there was none. */
          snapshot: Snapshot | null;
      };

/**
 * A listing in a project's public catalog: one the admin hasn't hidden and that has a state,
 * which includes `unavailable`, `missing` and `error` listings, shown with their status. A
 * `pending` listing has no install control or link yet.
 */
export type ProductListing =
    | (ProductListingCommon &
          ProductListingState<JetBrainsSnapshot> & {
              platform: 'jetbrains-marketplace';
              fields: JetBrainsFields;
          })
    | (ProductListingCommon &
          ProductListingState<BlenderSnapshot> & {
              platform: 'blender-extensions';
              fields: BlenderFields;
          });
