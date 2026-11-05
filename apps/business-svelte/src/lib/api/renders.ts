// Typed handlers for the render catalog served by the Ktor API under `/v1/creations/renders`.
// Ported from apps/business/util/render-api.ts.

const RENDER_API_URL = '/v1/creations/renders';

export interface RenderCatalogEntry {
    slug: string;
    tags: string[];
    basePath: string;
    imagePath: string;
    contentHash: string;
    description: string;
    displayName: string;
    publishDate: string;
    originalImage: string;
    uploadTimestamp: string;
}

export type RenderCatalog = RenderCatalogEntry[];

async function fetchJson<T>(url: string, errorMessage: string): Promise<T> {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${errorMessage}: ${res.status}`);
    return (await res.json()) as T;
}

/** Retrieves up to n renders, ordered by publish date from newest to oldest. */
export function getLatestRenders(n: number): Promise<RenderCatalog> {
    if (!Number.isSafeInteger(n) || n < 0) {
        throw new RangeError('n must be a nonnegative integer');
    }
    return fetchJson<RenderCatalog>(
        `${RENDER_API_URL}/latest/${n}`,
        'Unable to load the latest renders',
    );
}

/** Root-relative CDN path of a file inside a render's folder, e.g. `thumbnail.webp`. */
export function renderAssetPath(
    render: RenderCatalogEntry,
    file: string,
): string {
    const base = render.basePath.replace(/^\/+/, '').replace(/\/?$/, '/');
    return `/creations/${base}${file}`;
}

/** Root-relative CDN path of a render's full-resolution image. */
export function renderImagePath(render: RenderCatalogEntry): string {
    return `/creations/${render.imagePath.replace(/^\/+/, '')}`;
}
