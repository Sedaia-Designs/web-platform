export const CDN_BASE_URL = 'https://assets.sedaia-designs.org/';

/** Normalizes supported CDN image sources to a path relative to the CDN root. */
export function resolveCdnPath(src: string | undefined, includeBase = false): string {
    const path = src?.startsWith(CDN_BASE_URL)
        ? src.slice(CDN_BASE_URL.length)
        : src;

    const resolvedPath = (path ?? '').replace(/^\/+/, '');
    if (includeBase) return `${CDN_BASE_URL}${resolvedPath}`;
    return resolvedPath;
}
