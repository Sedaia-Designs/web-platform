import { createEffect, createMemo, For, Show, useContext } from 'solid-js';
import { asGroup, home, sections } from '~/lib/dashboard';
import { SessionContext } from '~/lib/session';
import type { NavLinkItem } from '~/types';
import NavGroup from '~/components/dashboard/NavGroup';
import NavLink from '~/components/dashboard/NavLink';

/** Whether `target` is in the shelf, or in the ribbon button that toggles it. */
function belongsToShelf(target: EventTarget | null): boolean {
    return (
        target instanceof Element &&
        !!target.closest(
            '#navigation-shelf, [aria-controls="navigation-shelf"]',
        )
    );
}

/** The slide-in navigation. It asks to close once a route is chosen or the user moves off it. */
export default function NavShelf(props: {
    isOpen: boolean;
    onClose: () => void;
}) {
    const homeLink = home();
    const session = useContext(SessionContext);
    // By role alone, so a keepalive doesn't rebuild the shelf
    const role = createMemo(() => session?.session().role);
    const shelfSections = createMemo(() => sections(role()));

    // A press outside closes it even when focus was never in the shelf, as after opening it
    createEffect(
        () => props.isOpen,
        (isOpen) => {
            if (!isOpen) return;
            const onPointerDown = (event: PointerEvent) => {
                if (!belongsToShelf(event.target)) props.onClose();
            };
            document.addEventListener('pointerdown', onPointerDown);
            return () =>
                document.removeEventListener('pointerdown', onPointerDown);
        },
    );

    /** Closes on any followed link, the current page's included. */
    function onClick(event: MouseEvent) {
        // These open the link in a new tab or window, or download it, and leave this page as it is
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            return;
        if ((event.target as Element).closest('a')) props.onClose();
    }

    /** Closes when focus moves elsewhere on the page. */
    function onFocusOut(event: FocusEvent) {
        // No related target: the window lost focus, or the press handler above covers it
        if (event.relatedTarget && !belongsToShelf(event.relatedTarget))
            props.onClose();
    }

    return (
        <nav
            id={'navigation-shelf'}
            aria-label={'Navigation'}
            data-expanded={props.isOpen}
            inert={!props.isOpen}
            onClick={onClick}
            onFocusOut={onFocusOut}
        >
            <aside class={'navigation-shelf'}>
                <ul class={'nav-section'}>
                    <li>
                        {/* Every page sits under the dashboard, so only its own page marks it */}
                        <NavLink route={homeLink} showIcon end />
                    </li>
                </ul>
                <For each={shelfSections()}>
                    {(section) => (
                        <section class={'nav-section'}>
                            <Show when={section.heading}>
                                {(heading) => (
                                    <h2 class={'nav-heading'}>{heading()}</h2>
                                )}
                            </Show>
                            <ul>
                                <For each={section.groups}>
                                    {(item) => (
                                        <li>
                                            <Show
                                                when={asGroup(item)}
                                                fallback={
                                                    <NavLink
                                                        route={
                                                            item as NavLinkItem
                                                        }
                                                        showIcon
                                                    />
                                                }
                                            >
                                                {(group) => (
                                                    <NavGroup
                                                        name={group().name}
                                                        icon={group().icon}
                                                        routes={group().routes}
                                                    />
                                                )}
                                            </Show>
                                        </li>
                                    )}
                                </For>
                            </ul>
                            <ul>
                                <For
                                    each={section.routes}
                                    keyed={(route) => route.path}
                                >
                                    {(route) => (
                                        <li>
                                            <NavLink route={route()} showIcon />
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </section>
                    )}
                </For>
            </aside>
        </nav>
    );
}
