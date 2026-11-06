import type { APIRoute } from 'astro';

const cdnOrigin = 'https://assets.sedaia-designs.org';

export function redirectToCdn(status: 307 | 308): APIRoute {
    return ({ request }) => {
        const incoming = new URL(request.url);
        const destination = new URL(
            `${incoming.pathname}${incoming.search}`,
            cdnOrigin,
        );
        return new Response(null, {
            status,
            headers: { Location: destination.toString() },
        });
    };
}
