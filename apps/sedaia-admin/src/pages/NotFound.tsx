import { Title } from '@solidjs/meta';

// The catch-all for paths outside /dashboard, shown to everyone. Keep it generic: no panel
// layout, no links into the panel, nothing that says this is an admin panel. Paths under
// /dashboard have their own 404 behind the session check; see "Not-found pages" in the app's
// README for why the two are kept apart. Its route in router.ts sets the 404 status in preload.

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
