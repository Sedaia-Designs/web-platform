import { Title } from '@solidjs/meta';
import type { RouteDefinition } from '@solidjs/router';
import { httpStatus } from '@solidjs/web';

// The catch-all for paths outside /dashboard, shown to everyone. Keep it generic: no panel
// layout, no links into the panel, nothing that says this is an admin panel. Paths under
// /dashboard have their own 404 behind the session check; see "Not-found pages" in the app's
// README for why the two are kept apart.
//
// httpStatus() is a no-op in the browser and takes effect when SSR is enabled; it runs in
// preload so the status code is set before the response head flushes.
export const route = {
    preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
    return (
        <main>
            <Title>Not Found - Solid App</Title>
            <h1>Page Not Found</h1>
            <p>
                Visit{' '}
                <a
                    href="https://docs.solidjs.com"
                    target="_blank"
                    rel="noreferrer"
                >
                    docs.solidjs.com
                </a>{' '}
                to learn how to build Solid apps.
            </p>
        </main>
    );
}
