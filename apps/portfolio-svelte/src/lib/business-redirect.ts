// The portfolio is this site's only page. Any other URL on the personal domain, such as an old
// link or a business page typed on the wrong domain, goes to the same path on the business site.

import { siteOrigins } from '@sedaia/ui-svelte';

/** Paths this app serves itself, even when it has no file for them. */
const ownPaths = /^\/_app\//;

/**
 * The business site URL for a request without a route here, keeping the path and query string, or
 * null for SvelteKit's own files (`/_app/...`), which 404 instead of redirecting.
 */
export function businessRedirect(
    url: URL,
    origin: string = siteOrigins.business,
): string | null {
    if (ownPaths.test(url.pathname)) return null;
    return `${origin}${url.pathname}${url.search}`;
}
