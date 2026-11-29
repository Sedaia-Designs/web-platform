import { useRouteMatches } from '@solidjs/router';
import { createMemo, For, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { toCrumbs } from '~/lib/dashboard';

/** The current page's place in the panel, styled like a browser's address bar. */
export default function Breadcrumbs() {
    const matches = useRouteMatches();
    const crumbs = createMemo(() => toCrumbs(matches()));

    return (
        <nav class={'breadcrumbs'} aria-label={'Breadcrumb'}>
            <IconBundle name={'globe'} />
            <ol>
                <For each={crumbs()} keyed={(crumb) => crumb.path}>
                    {(crumb, i) => (
                        <li>
                            <Show
                                when={i() < crumbs().length - 1}
                                fallback={
                                    <span aria-current={'page'}>
                                        {crumb().label}
                                    </span>
                                }
                            >
                                <a href={crumb().path}>{crumb().label}</a>
                            </Show>
                        </li>
                    )}
                </For>
            </ol>
        </nav>
    );
}
