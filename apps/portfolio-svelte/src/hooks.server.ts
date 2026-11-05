import type { Handle } from '@sveltejs/kit/hooks';
import { businessRedirect } from '#lib/business-redirect.ts';

// Prerendered pages are served as static files, so on Vercel this only runs for URLs without one.
// `vite dev` runs it for every request, so only URLs that match no route are redirected.
export const handle: Handle = ({ event, resolve }) => {
    const location =
        event.route.id === null ? businessRedirect(event.url) : null;
    if (location) {
        return new Response(null, { status: 308, headers: { location } });
    }
    return resolve(event);
};
