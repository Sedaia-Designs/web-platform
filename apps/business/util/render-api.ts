import { fetchApi } from '@sedaia/asyncHelpers';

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

/** Retrieves the complete render catalog. */
export function getRenderCatalog(): Promise<RenderCatalog> {
    return fetchApi<RenderCatalog>({
        apiRoute: RENDER_API_URL,
        errorMessage: 'Unable to load the render catalog',
        requestInit: { cache: 'no-store' },
    });
}

/** Retrieves up to n renders, ordered by publish date from newest to oldest. */
export function getLatestRenders(n: number): Promise<RenderCatalog> {
    if (!Number.isSafeInteger(n) || n < 0) {
        throw new RangeError('n must be a nonnegative integer');
    }
    return fetchApi<RenderCatalog>({
        apiRoute: `${RENDER_API_URL}/latest/${n}`,
        errorMessage: 'Unable to load the latest renders',
        requestInit: { cache: 'no-store' },
    });
}
