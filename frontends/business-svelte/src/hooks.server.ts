import type { Handle } from '@sveltejs/kit/hooks';
import { legacyRedirect } from '#lib/legacy-redirects.ts';

// Prerendered pages are served as static files, so this only runs for URLs without one, such as
// the moved SolidJS site pages and the product category segments.
export const handle: Handle = ({ event, resolve }) => {
    const redirect = legacyRedirect(event.url);
    if (redirect) {
        return new Response(null, {
            status: redirect.status,
            headers: { location: redirect.location },
        });
    }
    return resolve(event);
};
