// The personal domain's sitemap, which lists only the portfolio. The root vercel.json serves it at
// /sitemap.xml on the portfolio hosts, in place of the business site's sitemap: a sitemap may only
// list URLs on its own host.
import { renderSitemap } from '@sedaia/seoHelpers';
import { portfolioOrigin } from '#lib/portfolio-host.ts';

export const prerender = true;

export function GET(): Response {
    return new Response(renderSitemap(portfolioOrigin, [{ path: '/' }]), {
        headers: { 'content-type': 'application/xml; charset=utf-8' },
    });
}
