import type { APIRoute } from 'astro';

export const prerender = false;

const apiOrigin = 'https://api.sedaia-designs.org';

export const ALL: APIRoute = async ({ request }) => {
    const incoming = new URL(request.url);
    const destination = new URL(
        `${incoming.pathname}${incoming.search}`,
        apiOrigin,
    );

    const upstreamRequest = new Request(destination, request);
    return fetch(upstreamRequest, { redirect: 'manual' });
};
