// The documented products and their versions. This is the single source for the sidebar version
// groups (astro.config.mjs), the per-product sidebar (src/route-middleware.ts), the version
// picker (src/components/DocsSidebar.astro), `/<product>/latest/` redirects, and search filters.
//
// Each version's pages live in `src/content/docs/<product id>/versions/<version id>/`.
// To add a version: create that folder with an `index.md`, then add the version here.

/** `current`: the latest stable release (at most one per product). `previous`: an older release. */
export type VersionStatus = 'development' | 'current' | 'previous';

export interface ProductVersion {
    /** Folder name under `versions/`, also used in URLs, e.g. `7.4.1` */
    id: string;
    /** Version shown to readers, e.g. `7.4.1` */
    label: string;
    status: VersionStatus;
}

export interface Product {
    /** Top-level docs folder and URL segment, e.g. `sacr` */
    id: string;
    /** Sidebar group label; also identifies the product's group in route data */
    label: string;
    /** Short name used in search filters */
    shortName: string;
    /** Newest first. Empty for products without versioned docs. */
    versions: ProductVersion[];
}

export const products: Product[] = [
    {
        id: 'sacr',
        label: 'SACR',
        shortName: 'SACR',
        versions: [
            { id: '7.5.0', label: '7.5.0', status: 'development' },
            { id: '7.4.1', label: '7.4.1', status: 'current' },
        ],
    },
    {
        id: 'blender-dev',
        label: 'Blender Dev',
        shortName: 'Blender Dev',
        versions: [
            {
                id: '1.0.0-beta.4',
                label: '1.0.0-beta.4',
                status: 'development',
            },
        ],
    },
    {
        id: 'rig-utilities',
        label: 'Sakura Rig Utilities',
        shortName: 'Rig Utilities',
        versions: [],
    },
];

const statusLabels: Record<VersionStatus, string> = {
    current: 'Current release',
    development: 'In development',
    previous: 'Previous release',
};

export function getProduct(id: string | undefined): Product | undefined {
    return products.find((product) => product.id === id);
}

/** The version `/<product>/latest/` points to: the current release, else the newest version. */
export function getLatestVersion(product: Product): ProductVersion | undefined {
    return (
        product.versions.find((version) => version.status === 'current') ??
        product.versions[0]
    );
}

/** Sidebar label of a version's group, e.g. `Current release — 7.4.1`. */
export function versionGroupLabel(version: ProductVersion): string {
    return `${statusLabels[version.status]} — ${version.label}`;
}

/** Short status shown next to a version in the picker. */
export function versionStatusLabel(version: ProductVersion): string {
    return statusLabels[version.status].toLowerCase();
}

export function versionBasePath(
    product: Product,
    version: ProductVersion,
): string {
    return `/${product.id}/versions/${version.id}/`;
}

export interface DocsLocation {
    product: Product;
    /** The version the page belongs to, if it is inside `versions/<id>/` */
    version?: ProductVersion;
    /** Path inside the version folder, e.g. `guides/run-and-debug` (empty for its index) */
    versionPath?: string;
}

/** Resolves a docs entry id (e.g. `sacr/versions/7.4.1/reference`) to its product and version. */
export function locateEntry(id: string): DocsLocation | undefined {
    const [productId, maybeVersions, versionId, ...rest] = id.split('/');
    const product = getProduct(productId);
    if (!product) return undefined;
    if (maybeVersions !== 'versions' || !versionId) return { product };
    const version = product.versions.find((v) => v.id === versionId);
    if (!version) return { product };
    return { product, version, versionPath: rest.join('/') };
}

/** Sidebar groups for each version of a product, newest first, for astro.config.mjs. */
export function versionSidebarGroups(productId: string) {
    const product = getProduct(productId);
    if (!product) throw new Error(`Unknown docs product: ${productId}`);
    return product.versions.map((version) => ({
        label: versionGroupLabel(version),
        items: [
            {
                autogenerate: {
                    directory: `${product.id}/versions/${version.id}`,
                },
            },
        ],
    }));
}
