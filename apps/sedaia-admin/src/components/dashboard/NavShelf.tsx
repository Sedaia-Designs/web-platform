import { For, Show } from 'solid-js';
import { asGroup, home, sections } from '~/lib/dashboard';
import type { NavLinkItem } from '~/types';
import NavGroup from '~/components/dashboard/NavGroup';
import NavLink from '~/components/dashboard/NavLink';

export default function NavShelf(props: { isOpen: boolean }) {
    const homeLink = home();
    const shelfSections = sections();

    return (
        <nav
            id={'navigation-shelf'}
            aria-label={'Navigation'}
            data-expanded={props.isOpen}
            inert={!props.isOpen}
        >
            <aside class={'navigation-shelf'}>
                <ul class={'nav-section'}>
                    <li>
                        {/* Every page sits under the dashboard, so only its own page marks it */}
                        <NavLink route={homeLink} showIcon end />
                    </li>
                </ul>
                <For each={shelfSections}>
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
