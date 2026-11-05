import type { Handle } from '@sveltejs/kit/hooks';
import { legacyRedirect } from '#lib/legacy-redirects.ts';

// Prerendered pages are served as static files, so this only runs for URLs without one, such as
// the moved SolidJS site pages.
export const handle: Handle = ({ event, resolve }) => {
    const location = legacyRedirect(event.url);
    if (location) {
        return new Response(null, { status: 308, headers: { location } });
    }
    return resolve(event);
};
