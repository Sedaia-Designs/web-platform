// The portfolio is this site's only page. Any other URL on the personal domain, such as an old
// link or a business page typed on the wrong domain, goes to the same path on the business site.

// The plain module, not the package's index: the Worker (worker/index.ts) imports this file
import { siteOrigins } from '@sedaia/ui/sites';

/** SvelteKit's files (`/_app/`), which 404 instead. */
const ownPaths = /^\/_app\//;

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
