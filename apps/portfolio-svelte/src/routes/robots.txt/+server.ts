// The portfolio's robots.txt, prerendered to /robots.txt. It points crawlers at the sitemap on the
// canonical domain.
import { canonicalOrigins } from '@sedaia/ui-svelte';

export const prerender = true;

export function GET(): Response {
    const body = [
        'User-agent: *',
        'Disallow:',
        '',
        `Sitemap: ${canonicalOrigins.portfolio}/sitemap.xml`,
        '',
    ].join('\n');
    return new Response(body, {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
}
