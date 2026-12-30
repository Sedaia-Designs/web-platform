// URLs that the site's Worker (`worker/index.ts`) and, under `vite dev`, `src/hooks.server.ts` redirect: pages of the SolidJS business site that moved in the
// SvelteKit app (external links and search results still point at them), the portfolio, which moved
// to its own site, and the product category segments, which only organize product URLs and have no
// page of their own.

// Plain modules only: the Worker is bundled by Wrangler, without Vite's glob imports or asset loaders
import { siteOrigins } from '@sedaia/ui/sites';
import { productCategories } from '#lib/content/products/categories.ts';

/** Moved pages, redirected permanently (308). */
export const legacyRedirects: Readonly<Record<string, string>> = {
    '/products/blender-development': '/products/plugins/blender-development',
    '/products/sakura-character-rig': '/products/assets/sakura-character-rig',
    '/terms-and-conditions': '/legal/terms',
    '/privacy-policy/web': '/legal/privacy',
    '/explore': '/extras',
    // Served by frontends/portfolio-svelte on the personal domain
    '/portfolio': `${siteOrigins.portfolio}/`,
};

/**
 * Product category segments, redirected temporarily (307) to the product index, so browsers and
 * search engines keep `/products` as the page and don't cache the redirect.
 */
export const productSectionRedirects: Readonly<Record<string, string>> =
    Object.fromEntries(
        [...productCategories, 'apps'].map((segment) => [
            `/products/${segment}`,
            '/products',
        ]),
    );

export interface Redirect {
    status: 307 | 308;
    location: string;
}

/**
 * Where a redirected URL goes, keeping the query string (the product download links use
 * `?branch=&version=&build=`), or null when the URL is not redirected. A trailing slash is ignored.
 */
export function legacyRedirect(url: URL): Redirect | null {
    const path = url.pathname.replace(/(.)\/+$/, '$1');
    const moved = legacyRedirects[path];
    if (moved) return { status: 308, location: `${moved}${url.search}` };
    const section = productSectionRedirects[path];
    if (section) return { status: 307, location: `${section}${url.search}` };
    return null;
}
