import type { AccountRole } from '@sedaia/types/database';
import type {
    ListingState,
    ReleaseStatusLabel,
} from '@sedaia/types/api/v2/responses';

// What the /v2/admin/releases routes answer, mirrored from
// services/api-worker/src/v2/admin/releases/types.ts. Only the panel reads these, so they stay here
// rather than in @sedaia/types; keep the two in step.

// region Projects
/** One release channel of a project, as the panel edits it. */
export interface ReleaseBranch {
    key: string;
    /** One capital letter put before each version, e.g. `R`. */
    prefix: string;
    description: string;
}

/** A branch in the project list, with what the projects page shows about it. */
export interface ReleaseBranchSummary extends ReleaseBranch {
    /** The release holding the Latest label, if any. */
    latest: { id: string; version: string } | null;
    /** Releases not yet published or scheduled, deleted ones left out. */
    drafts: number;
    /** Releases published for a later date, deleted ones left out. */
    scheduled: number;
}

/** A project's settings, as `release_projects` stores them. */
export interface ReleaseProject {
    id: string;
    slug: string;
    name: string;
    /** Folder under `downloads/` on the CDN, ending in `/`. */
    cdnPrefix: string;
    multiBuild: boolean;
    versionFolders: boolean;
    targetSoftware: string | null;
    repositoryUrl: string | null;
    gitTagFormat: string;
    fileNameTemplate: string | null;
    changelogPresets: string[];
    updatedAt: string;
    /**
     * Whether a release has been published or scheduled. The slug, CDN folder, version folders
     * and branch keys and prefixes are then locked, since they form download URLs.
     */
    published: boolean;
}

/**
 * `POST /projects` and `PATCH /projects/{slug}`: every setting and the branches, in display order.
 * A `PATCH` removes the branches left out. Empty optional texts are sent as `null`.
 */
export interface ReleaseProjectInput {
    slug: string;
    name: string;
    cdnPrefix: string;
    multiBuild: boolean;
    versionFolders: boolean;
    targetSoftware: string | null;
    repositoryUrl: string | null;
    gitTagFormat: string;
    fileNameTemplate: string | null;
    changelogPresets: string[];
    branches: ReleaseBranch[];
}

/** A marketplace listing as the projects page badges it. */
export interface ReleaseListingBadge {
    id: string;
    /** A registry key, e.g. `jetbrains-marketplace`. */
    platform: string;
    /** Null until the listing's first sync. */
    state: ListingState | null;
    hidden: boolean;
}

/** `GET /projects`, and the answer to a project write. Branches and listings are in display order. */
export interface ReleaseProjectResponse extends ReleaseProject {
    branches: ReleaseBranchSummary[];
    listings: ReleaseListingBadge[];
    /**
     * Whether the session may change the project's releases and listings: always for root and
     * sudoers, otherwise only for a manager of the project.
     */
    canManage: boolean;
}

/** One manager of a project, as `GET /projects/{slug}/managers` lists them. */
export interface ReleaseProjectManager {
    username: string;
    displayName: string;
    role: AccountRole;
    /** When the grant was made. */
    grantedAt: string;
    /** The granter's username, or `null` once their account is deleted. */
    grantedBy: string | null;
}
// endregion

// region Keys
/** What a CI API key may do: `draft` sends drafts, `publish` also publishes the drafts it sent. */
export type ApiKeyScope = 'draft' | 'publish';

/**
 * Where a key stands now, first match wins: `revoked`, `expired`, `expiring` (expires within 14
 * days), `unused` (never used) or `active`.
 */
export type ApiKeyStatus =
    'unused' | 'active' | 'expiring' | 'expired' | 'revoked';

/** One CI API key of a project, as `GET /projects/{slug}/keys` lists it. Never holds a secret. */
export interface ApiKeySummary {
    id: string;
    name: string;
    scope: ApiKeyScope;
    /** Branch keys the key may write; empty means every branch of the project. */
    branches: string[];
    status: ApiKeyStatus;
    /** The creator's username, or `null` once their account is deleted. */
    createdBy: string | null;
    createdAt: string;
    expiresAt: string;
    lastUsedAt: string | null;
    lastUsedIp: string | null;
    revokedAt: string | null;
    /** The revoker's username, or `null` when not revoked or once their account is deleted. */
    revokedBy: string | null;
}

/** One build slot of a CI target: what the latest release calls it. */
export interface CiTargetBuild {
    /** The build's key. */
    name: string;
    label: string;
    fileName: string;
}

/** Where a CI key's builds go: its project, the branches it may write and the build slots. */
export interface CiTarget {
    project: string;
    /** The allowed branches, in display order: the key's own, or all of the project's. */
    branches: { key: string; prefix: string }[];
    fileNameTemplate: string | null;
    /** The builds of the project's latest release on the allowed branches; empty if none. */
    builds: CiTargetBuild[];
}

/** The release manifest a workflow sends to `POST /v2/ci/releases`, filled in from a target. */
export interface CiManifestTemplate {
    branch: string;
    version: string;
    changelog: string;
    builds: {
        name: string;
        fileName: string;
        size: number;
        contentType: string;
        sha256: string;
    }[];
}

/** What a repository needs to publish with a key. Holds no token. */
export interface ApiKeySetup {
    /** The Actions secret to save the token as. */
    secret: { name: string };
    /** The Actions variables to set. */
    variables: { SEDAIA_API_URL: string; SEDAIA_PROJECT: string };
    target: CiTarget;
    manifest: CiManifestTemplate;
}

/** The answer to `POST /projects/{slug}/keys`, the only one that carries the token. */
export interface ApiKeyCreated {
    key: ApiKeySummary;
    setup: ApiKeySetup;
    /** The full token, shown once; it can't be read again. */
    token: string;
}
// endregion

// region Listings
/** How the panel shows one field of a platform's listing form. */
export interface ListingFieldSpec {
    label: string;
    help?: string;
    placeholder?: string;
    /** `text` is one input; `branch-map` maps each of the project's branches to a value. */
    kind: 'text' | 'branch-map';
    required: boolean;
}

/** A platform as `GET /platforms` lists it. */
export interface ListingPlatform {
    /** A registry key, e.g. `jetbrains-marketplace`. */
    key: string;
    name: string;
    domain: string;
    /** By field name, in the order the form shows them. */
    fieldSpecs: Record<string, ListingFieldSpec>;
}

/** What a release's version of a listing must look like. */
export type ListingVersionScheme = 'semver' | 'free';

/**
 * `PATCH /projects/{slug}/listings/{id}`: any of the fields, each left out keeping its value, with
 * the `updatedAt` the listing was loaded at.
 */
export interface ReleaseListingEdit {
    updatedAt: string;
    fields?: Record<string, unknown>;
    hidden?: boolean;
    perReleaseVersions?: boolean;
    versionScheme?: ListingVersionScheme;
}

/** One marketplace listing of a project, as the panel edits it. */
export interface ReleaseListingResponse {
    id: string;
    /** A registry key, e.g. `jetbrains-marketplace`. */
    platform: string;
    /** As stored; the platform's field schema describes it. */
    fields: Record<string, unknown>;
    /** The registry's identity of the fields, unique per platform. */
    identity: string;
    /** Null until a sync has succeeded. */
    snapshot: Record<string, unknown> | null;
    pageUrl: string | null;
    /** Null before the first sync. */
    state: ListingState | null;
    /** When a sync last ran, successful or not. */
    syncedAt: string | null;
    /** The last sync's failure; null after a success. */
    syncError: string | null;
    hidden: boolean;
    /** Whether each release records its own version of the listing, rather than using the release's. */
    perReleaseVersions: boolean;
    /** What a release's version of the listing must look like: full semver, or any text without spaces. */
    versionScheme: ListingVersionScheme;
    displayOrder: number;
    /** The row version a listing edit sends back. */
    updatedAt: string;
}

/** A listing with its platform's name and domain, as the listing routes answer; null once the platform has left the registry. */
export interface ReleaseListingDetail extends ReleaseListingResponse {
    name: string | null;
    domain: string | null;
}
// endregion

// region Releases
/**
 * Where a release is in its lifecycle: `draft` until it's published or scheduled, `scheduled`
 * before its date, `published` (or `hidden`) after it, and `deleting` once scheduled for deletion.
 */
export type ReleaseState =
    'draft' | 'scheduled' | 'published' | 'hidden' | 'deleting';

/** One build of a release, without its notes. */
export interface ReleaseBuildSummary {
    id: string;
    buildKey: string;
    label: string;
    fileName: string;
    /** Null until an upload is verified. */
    sizeBytes: number | null;
    uploaded: boolean;
    published: boolean;
    deleteAfter: string | null;
}

/** One build of a release with everything the editor shows. */
export interface ReleaseBuild extends ReleaseBuildSummary {
    notes: string | null;
    /** Lowercase hex; null until an upload is verified. */
    sha256: string | null;
    /** Null until an upload is verified. */
    contentType: string | null;
    uploadedAt: string | null;
    /** The CDN path without `downloads/`; null until published. */
    cdnPath: string | null;
    publishedAt: string | null;
    /** The row version a build edit sends back. */
    updatedAt: string;
}

/** A release's own version of a listing that has versions set on each release. */
export interface ReleaseListingVersion {
    listingId: string;
    version: string;
}

/** A release in a project's list: `GET /projects/{slug}/releases`, highest version first per branch. */
export interface ReleaseSummary {
    id: string;
    projectSlug: string;
    branchKey: string;
    /** Version without the branch prefix, e.g. `7.4.1`. */
    version: string;
    /** The branch prefix joined with the version, e.g. `R7.4.1`. */
    displayVersion: string;
    /** The branch prefix joined with the major version, e.g. `R7`. */
    major: string;
    state: ReleaseState;
    /** `YYYY-MM-DD`; null for a draft. */
    publishDate: string | null;
    undated: boolean;
    hidden: boolean;
    /** In alphabetical order. */
    labels: ReleaseStatusLabel[];
    /**
     * The release's recorded version of each listing, including those of listings whose switch is
     * off, which are ignored until it's on again.
     */
    listingVersions: ReleaseListingVersion[];
    /** In display order, deleted ones included. */
    builds: ReleaseBuildSummary[];
    /** The key that created the release from CI; null for one made in the panel, or once the key is deleted. */
    createdByApiKey: { id: string; name: string; scope: ApiKeyScope } | null;
    updatedAt: string;
    deleteAfter: string | null;
}

/** One release with everything the editor shows: `GET /{id}`, and the answer to every release write. */
export interface ReleaseResponse extends ReleaseSummary {
    /** In display order, deleted ones included. */
    builds: ReleaseBuild[];
    /** Null: the project's name. */
    productName: string | null;
    requiresVersion: string | null;
    requiresVersionBasis: 'stated' | 'current at release' | null;
    license: string | null;
    /** The changelog as one Markdown document, as written. */
    changelog: string;
    notes: string;
    gitTag: string;
    createdAt: string;
}

/** What a release needs beyond its project's: what the editor's Details fieldset holds. */
export interface ReleaseRequires {
    version: string;
    basis: 'stated' | 'current at release';
}

/**
 * `POST /projects/{slug}/releases`: a new draft. The version may carry its branch's prefix
 * (`R7.4.1`); empty texts are sent as `null`. Builds come with step 11 of the release plan.
 */
export interface ReleaseCreate {
    branchKey: string;
    version: string;
    productName: string | null;
    requires: ReleaseRequires | null;
    license: string | null;
    changelog: string;
    notes: string;
    /**
     * The version of each listing that has versions set on each release, one entry per such
     * listing; an empty version removes it. Left out, the recorded versions stay.
     */
    listingVersions?: ReleaseListingVersion[];
}

/**
 * `PATCH /{id}`'s fields: any of them, each left out keeping its value. The branch and version
 * change only on a draft, and `hidden` only once published.
 */
export type ReleaseEdit = Partial<ReleaseCreate> & { hidden?: boolean };

/**
 * `POST /{id}/builds`: a new build, without its file. A single-build project's build leaves the
 * key out and gets `bundle`; a multi-build project's needs one. Empty notes are sent as `null`.
 */
export interface ReleaseBuildCreate {
    buildKey?: string;
    label: string;
    notes: string | null;
    fileName: string;
}

/**
 * `PATCH /{id}/builds/{buildId}`'s fields: any of them, each left out keeping its value. The key
 * and file name change only before the build is published or its release is scheduled.
 */
export type ReleaseBuildEdit = Partial<ReleaseBuildCreate>;

/**
 * `POST /{id}/builds/{buildId}/upload`: where the browser `PUT`s the file, and the release, whose
 * build now shows no verified file until the upload is finished.
 */
export interface ReleaseUploadResponse {
    upload: {
        /** Sent back to `…/upload/finish`. */
        id: string;
        url: string;
        method: 'PUT';
        /** Headers the `PUT` must carry. */
        headers: { 'Content-Type': string };
        /** When the URL stops working; a `PUT` already started keeps going. */
        expiresAt: string;
    };
    release: ReleaseResponse;
}
// endregion

/** Error kinds the release routes answer with, beside the shared ones. */
export type ReleaseErrorCode =
    | 'invalid_request'
    | 'not_found'
    | 'stale_row'
    | 'conflict'
    | 'name_taken'
    | 'not_publishable'
    | 'object_exists'
    | 'object_missing'
    | 'file_changed'
    | 'listing_not_found'
    | 'unknown_channels'
    | 'xml_id_mismatch'
    | 'size_mismatch'
    | 'hash_mismatch'
    | 'r2_error'
    | 'internal_error';

/** The body of a refused release request. */
export interface ReleaseErrorResponse {
    code: ReleaseErrorCode;
    /** Human-readable explanation. Do not parse it; it can change. */
    message: string;
    /** For `not_publishable`: the keys of the builds without a verified file; for `file_changed`, the build whose file changed. */
    builds?: string[];
    /** For `object_exists`: the CDN paths (without `downloads/`) already taken. */
    paths?: string[];
    /** For `size_mismatch` and `hash_mismatch`: what the upload declared and what R2 holds. */
    expected?: string | number;
    actual?: string | number;
}
