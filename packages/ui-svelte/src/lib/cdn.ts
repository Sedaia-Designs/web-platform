// Images and other public files live on the asset CDN, not in this app. Content and props hold
// root-relative CDN paths (`/images/...`, `/creations/<year>/...`); markup turns them into URLs with
// `cdnUrl` at the point of use, so the browser fetches them from the CDN directly instead of through
// the redirects in the business app's vercel.json.

export const CDN_ORIGIN = 'https://assets.sedaia-designs.org';

/** The CDN URL of a root-relative CDN path, e.g. `/images/headers/about-preview.avif`. */
export function cdnUrl(path: string): string {
    if (!path.startsWith('/') || path.startsWith('//')) {
        throw new Error(`CDN paths must be root-relative: ${path}`);
    }
    return `${CDN_ORIGIN}${path}`;
}
