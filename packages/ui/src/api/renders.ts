// Typed handlers for the render catalog served by the API under `/v2/creations/renders`.
// Ported from apps/business/util/render-api.ts.

import type { RenderCatalogEntry } from '@sedaia/types/api/v2/responses';
import { cdnUrl } from '#lib/cdn.ts';

export type { RenderCatalogEntry };

const RENDER_API_URL = '/v2/creations/renders';

export type RenderCatalog = RenderCatalogEntry[];

async function fetchJson<T>(url: string, errorMessage: string): Promise<T> {
    // Default caching: the API's Cache-Control lets the browser reuse a response briefly, and
    // Cloudflare's edge caches the catalog until the admin panel purges it.
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${errorMessage}: ${res.status}`);
    return (await res.json()) as T;
}

/** Retrieves the complete render catalog. */
export function getRenderCatalog(): Promise<RenderCatalog> {
    return fetchJson<RenderCatalog>(
        RENDER_API_URL,
        'Unable to load the render catalog',
    );
}

/** Groups renders by publish year, newest year and newest render first. */
export function groupRendersByYear(
    renders: RenderCatalog,
): { year: string; renders: RenderCatalog }[] {
    const byDate = [...renders].sort((left, right) =>
        right.publishDate.localeCompare(left.publishDate),
    );
    const groups = new Map<string, RenderCatalog>();
    for (const render of byDate) {
        const year = /^\d{4}/.exec(render.publishDate)?.[0] ?? 'Undated';
        groups.set(year, [...(groups.get(year) ?? []), render]);
    }
    return [...groups].map(([year, renders]) => ({ year, renders }));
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

/**
 * Up to n of the newest renders that aren't marked mature, for showcases that show renders
 * without a notice. Asks for extra renders so that mature ones don't leave the showcase short.
 */
export async function getLatestSafeRenders(n: number): Promise<RenderCatalog> {
    const renders = await getLatestRenders(n * 2);
    return renders.filter((render) => !render.mature).slice(0, n);
}

/** CDN URL of a file inside a render's folder, e.g. `thumbnail.webp`. */
export function renderAssetUrl(
    render: RenderCatalogEntry,
    file: string,
): string {
    const base = render.basePath.replace(/^\/+/, '').replace(/\/?$/, '/');
    return cdnUrl(`/creations/${base}${file}`);
}

/** CDN URL of a render's full-resolution image. */
export function renderImageUrl(render: RenderCatalogEntry): string {
    return cdnUrl(`/creations/${render.imagePath.replace(/^\/+/, '')}`);
}
