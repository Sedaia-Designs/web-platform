import type { APIRoute } from 'astro';
import { redirectToCdn } from '../../lib/cdn-redirect';

export const prerender = false;

export const GET: APIRoute = (context) => {
    const path = context.params.path ?? '';
    if (!/^\d{4}\/.+/.test(path)) {
        return new Response(null, { status: 404 });
    }
    return redirectToCdn(308)(context);
};
