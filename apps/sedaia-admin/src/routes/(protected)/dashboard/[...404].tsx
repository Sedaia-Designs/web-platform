import { Title } from '@solidjs/meta';
import { useLocation } from '@solidjs/router';
import { defineFileRoute } from '@solidjs/router/fs';
import { httpStatus } from '@solidjs/web';
import { For, Show, useContext } from 'solid-js';
import { Anchor } from '@sedaia/ui/solid';
import { paths } from '~/router';
import { ToolHistoryContext } from '~/tool-history';

// Unknown paths under /dashboard land here, inside the protected layout. Signed-out visitors
// never reach it: the layout's preload sends them to login first, so the panel's paths can't be
// probed by comparing a 404 against a login redirect. Keep it in the (protected) group; see
// "Not-found pages" in the app's README.
export const route = defineFileRoute('/dashboard/*404', {
    info: { breadcrumb: 'Not Found' },
    // A no-op in the browser; sets the status under SSR
    preload: () => httpStatus(404),
});

export default function DashboardNotFound() {
    const location = useLocation();
    const toolHistory = useContext(ToolHistoryContext);

    return (
        <main class={'not-found'}>
            <Title>Not Found - Sedaia Admin</Title>
            <p class={'not-found-code'}>404</p>
            <h1>Page not found</h1>
            <p>
                There is no page at <code>{location.pathname}</code>. It may
                have moved, or the link may be mistyped.
            </p>
            <div class={'not-found-actions'}>
                <Anchor href={String(paths.dashboard())} emboss>
                    Go to the Dashboard
                </Anchor>
                <button
                    type={'button'}
                    class={'button'}
                    onClick={() => history.back()}
                >
                    Go back
                </button>
            </div>
            <Show when={toolHistory.history().length > 0}>
                <section class={'not-found-recent'}>
                    <h2>Recent Tools</h2>
                    <ul>
                        <For
                            each={toolHistory.history()}
                            keyed={(tool) => tool.path}
                        >
                            {(tool) => (
                                <li>
                                    <Anchor href={tool().path}>
                                        {tool().name}
                                    </Anchor>
                                </li>
                            )}
                        </For>
                    </ul>
                </section>
            </Show>
        </main>
    );
}
