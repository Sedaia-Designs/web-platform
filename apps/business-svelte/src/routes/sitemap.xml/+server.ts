// The sitemap of the business site, prerendered to /sitemap.xml and listed in robots.txt.
//
// It updates itself: every `+page.svelte` route is listed, so a new static page appears without
// being registered here. Dynamic routes are expanded below; a new one that isn't fails the build
// until it is added to `dynamicRoutes`.
import { renderSitemap, routePathsFromFiles } from '@sedaia/seoHelpers';
import { productsIn } from '#lib/content/products/index.ts';
import { portfolioPath } from '#lib/portfolio-host.ts';
import { canonicalOrigins } from '@sedaia/ui-svelte';

export const prerender = true;

/** Pages left out: the portfolio's canonical URL is on the personal domain. */
const excludedPaths = new Set([portfolioPath]);

/** The concrete paths of each dynamic route. */
const dynamicRoutes: Record<string, () => string[]> = {
    '/products/assets/[slug]': () =>
        productsIn('assets').map(({ href }) => href),
    '/products/plugins/[slug]': () =>
        productsIn('plugins').map(({ href }) => href),
};

export function GET(): Response {
    const routes = routePathsFromFiles(
        Object.keys(import.meta.glob('/src/routes/**/+page.svelte')),
        { routesDir: '/src/routes', convention: 'sveltekit' },
    );

    const dynamicPaths = routes.dynamic.flatMap((route) => {
        const expand = dynamicRoutes[route];
        if (!expand) {
            throw new Error(
                `The sitemap doesn't cover the dynamic route ${route}; add it to dynamicRoutes in src/routes/sitemap.xml/+server.ts`,
            );
        }
        return expand();
    });

    const paths = [...routes.static, ...dynamicPaths].filter(
        (path) => !excludedPaths.has(path),
    );

    return new Response(
        renderSitemap(
            canonicalOrigins.business,
            paths.map((path) => ({ path })),
        ),
        { headers: { 'content-type': 'application/xml; charset=utf-8' } },
    );
}
