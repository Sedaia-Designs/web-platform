import type { ProductListing } from './listings.js';

/**
 * A status label on a release. Latest sits on one release per branch, and Recommended on one per
 * project; LTS and Deprecated may be on any number.
 */
export type ReleaseStatusLabel =
    'latest' | 'recommended' | 'lts' | 'deprecated';

/**
 * One published file of a release. Only published builds that aren't being deleted are listed,
 * so the file, its size and its hash are always present.
 */
export interface ProductBuild {
    /** Key of the build within its release, e.g. `Pack` or `Windows-x64`. */
    buildKey: string;
    /** Label shown for the build, e.g. `RC1`, `Lite`. */
    label: string;
    notes: string | null;
    fileName: string;
    /**
     * Path of the file on the asset CDN, relative to `downloads/`, as in the `/v1` catalogs;
     * it ends in fileName.
     */
    path: string;
    sizeBytes: number;
    /** Lowercase hex SHA-256 of the file. */
    sha256: string;
    contentType: string | null;
}

/** One published release of a branch. */
export interface ProductRelease {
    id: string;
    /** Version without the branch prefix, e.g. `5.1.0` or `1.0.0-beta.3`. */
    version: string;
    /** The branch prefix joined with version, e.g. `B5.1.0`. */
    displayVersion: string;
    /** The branch prefix joined with the major version, e.g. `B5`. */
    major: string;
    /** Name the release came out under: the project's name unless it was renamed since. */
    productName: string;
    /** `YYYY-MM-DD`, or null when the release has no known date. */
    publishDate: string | null;
    /** Version of the target software the release needs, e.g. Blender `5.0`. */
    requiresVersion: string | null;
    /** Whether the release stated requiresVersion or it was the version current at release. */
    requiresVersionBasis: 'stated' | 'current at release' | null;
    license: string | null;
    gitTag: string;
    /**
     * The changelog as one Markdown document, empty when there is none. Its highest-level
     * headings are its sections; split it with `changelogSections` and render it with
     * `renderMarkdown` from `@sedaia/lib`.
     */
    changelog: string;
    /** Markdown notes beside the changelog, empty when there are none. */
    notes: string;
    /** In alphabetical order. */
    labels: ReleaseStatusLabel[];
    /** In display order. */
    builds: ProductBuild[];
}

/** One branch of a project, e.g. `stable` with prefix `B`. */
export interface ProductBranch {
    key: string;
    /** One capital letter put before each version. */
    prefix: string;
    description: string;
    /** Highest version first. */
    releases: ProductRelease[];
}

/**
 * A project's public release catalog: `GET /v2/products/{project}`, read from the
 * `release_catalog` view. Releases that are hidden, not yet due or being deleted are left out.
 */
export interface ProductCatalog {
    slug: string;
    name: string;
    /** Software the releases are for, e.g. `Blender`; names the requiresVersion field. */
    targetSoftware: string | null;
    repositoryUrl: string | null;
    /** In display order. */
    branches: ProductBranch[];
    /** Where else the project can be installed from, in display order. */
    listings: ProductListing[];
}
