// The portfolio's sitemap, prerendered to /sitemap.xml and listed in robots.txt. The portfolio is the
// site's only page; a sitemap may only list URLs on its own host, so business pages aren't here.
import { renderSitemap } from '@sedaia/seoHelpers';
import { canonicalOrigins } from '@sedaia/ui-svelte';

export const prerender = true;

export function GET(): Response {
    return new Response(
        renderSitemap(canonicalOrigins.portfolio, [{ path: '/' }]),
        { headers: { 'content-type': 'application/xml; charset=utf-8' } },
    );
}
