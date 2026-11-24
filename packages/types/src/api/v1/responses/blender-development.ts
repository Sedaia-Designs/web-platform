/** One downloadable Blender Dev plugin archive. */
export interface BlenderDevelopmentArtifact {
    /** Semantic version with a `beta.N` or `SNAPSHOT` pre-release label, e.g. `1.0.0-beta.3`. */
    version: string;
    fileName: string;
    /** Path of the archive under `https://assets.sedaia-designs.org/downloads/`. */
    path: string;
    /** Release date. */
    date: string | null;
    /** Archive size for display, e.g. `3.5 MB`. */
    size: string | null;
    /** Archive size in bytes. */
    sizeBytes: number;
    /** Lowercase hex SHA-256 of the archive. */
    sha256: string;
    /** Release notes. */
    notes: string | null;
    license: string | null;
    /** `beta` or `canary`. */
    branch: string;
    /** Major version with its branch letter: `B` for beta, `C` for canary. */
    major: string;
}

/**
 * Body of `GET /v1/products/blender-development`: every Blender Dev artifact,
 * grouped by branch and then by major version.
 */
export interface BlenderDevelopmentCatalog {
    name: string;
    /** Branch (`beta` or `canary`) mapped to major version (e.g. `B1`) mapped to its artifacts. */
    branches: Record<string, Record<string, BlenderDevelopmentArtifact[]>>;
}
