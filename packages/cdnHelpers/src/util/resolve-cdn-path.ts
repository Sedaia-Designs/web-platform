export const CDN_BASE_URL = 'https://assets.sedaia-designs.org';

/**
 * Removes the CDN base URL and ensures a nonempty path starts with a slash.
 *
 * @param {string | undefined} src - The source path to resolve. It may include the base URL or not.
 * @return {string} A root-relative path, or an empty string when src is missing.
 */
export function resolveCdnPath(src: string | undefined): string {
    if (!src) return '';

    const path = src.startsWith(`${CDN_BASE_URL}/`)
        ? src.slice(CDN_BASE_URL.length)
        : src;

    return path.startsWith('/') ? path : `/${path}`;
}
