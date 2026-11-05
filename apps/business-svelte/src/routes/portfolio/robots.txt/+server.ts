// The personal domain's robots.txt, served at /robots.txt on the portfolio hosts by the root
// vercel.json. It points crawlers at the personal domain's own sitemap.
import { portfolioOrigin } from '#lib/portfolio-host.ts';

export const prerender = true;

export function GET(): Response {
    const body = [
        'User-agent: *',
        'Disallow:',
        '',
        `Sitemap: ${portfolioOrigin}/sitemap.xml`,
        '',
    ].join('\n');
    return new Response(body, {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
}
