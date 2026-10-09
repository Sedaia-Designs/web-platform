export const CDN_BASE_URL = 'https://assets.sedaia-designs.org';

/**
 * Resolves a given CDN path by removing any leading base URL. Paths should always start with a forward slash "/"
 *
 * @param {string | undefined} src - The source path to resolve. It may include the base URL or not.
 * @return {string} The resolved CDN path without the base URL, or with the base URL if `includeBase` is true.
 */
export function resolveCdnPath(src: string | undefined): string {
    const path = src?.startsWith(CDN_BASE_URL)
        ? src.slice(CDN_BASE_URL.length)
        : src;

    return (path ?? '');
}
