/** One downloadable build of a SACR release. */
export interface SacrBuild {
    /** Build identifier used in download paths, e.g. `Standard`, `Lite` or `Pack`. */
    buildKey: string;
    /** Name shown to readers. */
    label: string;
    fileName: string;
    /**
     * Path of the archive under `https://assets.sedaia-designs.org/downloads/`,
     * e.g. `blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Lite.zip`.
     */
    path: string;
    /** Archive size in bytes. */
    sizeBytes: number;
    /** Lowercase hex SHA-256 of the archive. */
    sha256: string;
    notes: string | null;
}

/** One SACR release and its builds. */
export interface SacrRelease {
    /** Branch letter (`R`, `B` or `C`) followed by the semantic version, e.g. `R7.4.1`. */
    version: string;
    /** Release date. */
    date: string | null;
    /** Blender version the release targets, e.g. `5.0`. */
    blenderVersion: string | null;
    /**
     * How blenderVersion was determined: `stated` in the release, or the Blender
     * version `current at release`. Present exactly when blenderVersion is.
     */
    blenderVersionBasis: string | null;
    /** Version the changelog is filed under, e.g. `7.4.1`. */
    changelogRef: string | null;
    /** Changelog sections, such as `Added` or `Fixed`, each mapped to a Markdown list. */
    changelog: Record<string, string> | null;
    /** Downloadable builds, in display order. */
    builds: SacrBuild[];
}

/** A release channel and its releases. */
export interface SacrBranch {
    description: string;
    /** Releases on the branch, newest first. */
    versions: SacrRelease[];
}

/** Body of `GET /v1/products/sakura-character-rig`: every SACR branch with its releases and builds. */
export interface SacrCatalog {
    name: string;
    /** Host application of the product. */
    software: string;
    /** Branches keyed by `release`, `beta` or `canary`. */
    branches: Record<string, SacrBranch>;
}
