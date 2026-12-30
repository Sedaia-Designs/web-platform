// Typed handler for the product release catalogs served by the API under `/v2/products`. Every
// project's catalog has the same shape, so one adapter turns it into the `DownloadCatalog` the
// product pages' download section shows. Built on the shared fetch helpers in @sedaia/api.
//
// Download links use the API redirect route (`.../{branch}/{version}/{buildKey}`), never a CDN URL
// built from a build's bucket-relative `path`. The admin and CI routes under `/v2` need a session
// or a repository credential; never call them from here.

import { fetchJson, joinPath } from '@sedaia/api';
import type {
    ProductCatalog,
    ProductListing,
    ProductListingVersion,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';

// Default caching: the API's Cache-Control lets the browser reuse a response briefly, and
// Cloudflare's edge caches the catalog until the admin panel purges it.
const API_URL = '/v2/products';

/** Slug of a project in the release catalog. */
export type DownloadSource = 'blender-development' | 'sakura-character-rig';

export interface DownloadBuild {
    /** Identifies the build within its release */
    key: string;
    label: string;
    /** Display file size */
    size: string;
    href: string;
    notes: string | null;
}

export interface DownloadRelease {
    /** Shown and used in `?version=`: the version with or without its branch prefix, per product */
    version: string;
    /** The other form of the version, also accepted in `?version=` */
    alias: string;
    /** `YYYY-MM-DD` */
    date: string | null;
    /** Version of the catalog's `targetSoftware` the release needs, e.g. `5.0` */
    requiresVersion: string | null;
    /** Markdown, empty when there is none */
    changelog: string;
    /** Markdown notes beside the changelog, empty when there are none */
    notes: string;
    /** The version of each marketplace listing the release ships */
    listingVersions: ProductListingVersion[];
    /** Ordered by preference; the first build is selected by default */
    builds: DownloadBuild[];
}

export interface DownloadChannel {
    key: string;
    label: string;
    /** Newest first */
    releases: DownloadRelease[];
}

export interface DownloadCatalog {
    /** Software the releases are for, e.g. `Blender`; names `requiresVersion` */
    targetSoftware: string | null;
    channels: DownloadChannel[];
    /** Where else the project can be installed from, in display order */
    listings: ProductListing[];
}

export interface DownloadOptions {
    /** Show versions with their branch prefix, e.g. `R7.4.1` rather than `7.4.1` */
    prefixedVersions?: boolean;
}

const channelLabels: Record<string, string> = {
    release: 'Stable',
    beta: 'Beta',
    canary: 'Canary',
};

const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

/**
 * Sakura Character Rig builds in order of preference. The catalog already orders them this way;
 * the site keeps its own order so a catalog edit can't put the Lite build first. Unknown keys keep
 * the catalog's order after these.
 */
const buildPriority = (key: string) => {
    switch (key.toLowerCase()) {
        case 'pack':
            return 0;
        case 'standard':
        case 'default':
            return 1;
        case 'lite':
            return 2;
        default:
            return 3;
    }
};

function downloadRelease(
    project: DownloadSource,
    branch: string,
    release: ProductRelease,
    { prefixedVersions = false }: DownloadOptions,
): DownloadRelease {
    // Array.prototype.sort is stable, so builds the priority doesn't rank keep the catalog's order
    const builds = [...release.builds].sort(
        (left, right) =>
            buildPriority(left.buildKey) - buildPriority(right.buildKey),
    );
    return {
        version: prefixedVersions ? release.displayVersion : release.version,
        alias: prefixedVersions ? release.version : release.displayVersion,
        date: release.publishDate,
        requiresVersion: release.requiresVersion,
        changelog: release.changelog,
        notes: release.notes,
        listingVersions: release.listingVersions,
        builds: builds.map((build) => ({
            key: build.buildKey,
            label: build.label,
            size: formatSize(build.sizeBytes),
            // The route takes the version with or without its prefix
            href: joinPath(
                API_URL,
                project,
                branch,
                release.version,
                build.buildKey,
            ),
            notes: build.notes,
        })),
    };
}

/** Retrieves a product's release catalog, as channels of releases and its marketplace listings. */
export async function getDownloadCatalog(
    project: DownloadSource,
    options: DownloadOptions = {},
): Promise<DownloadCatalog> {
    const catalog = await fetchJson<ProductCatalog>(
        joinPath(API_URL, project),
        'Unable to load the download catalog',
    );
    return {
        targetSoftware: catalog.targetSoftware,
        channels: catalog.branches.map((branch) => ({
            key: branch.key,
            label: channelLabels[branch.key] ?? branch.key,
            releases: branch.releases.map((release) =>
                downloadRelease(project, branch.key, release, options),
            ),
        })),
        listings: catalog.listings,
    };
}
