// The portfolio is this site's only page. Any other URL on the personal domain, such as an old
// link or a business page typed on the wrong domain, goes to the same path on the business site.

import { siteOrigins } from '@sedaia/ui-svelte';

/** SvelteKit's files (`/_app/`) and Vercel's (`/_vercel/`, such as Web Analytics), which 404 instead. */
const ownPaths = /^\/_(?:app|vercel)\//;

/**
 * The business site URL for a request without a route here, keeping the path and query string, or
 * null for the app's and the platform's own files, which 404 instead of redirecting.
 */
export function businessRedirect(
    url: URL,
    origin: string = siteOrigins.business,
): string | null {
    if (ownPaths.test(url.pathname)) return null;
    return `${origin}${url.pathname}${url.search}`;
}
