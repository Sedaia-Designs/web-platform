import { For, Show, useContext } from 'solid-js';
import { asGroup, home, sections } from '~/lib/dashboard';
import { ToolHistoryContext } from '~/lib/tool-history';
import type { NavLinkItem } from '~/types';
import NavGroup from '~/components/dashboard/NavGroup';
import NavLink from '~/components/dashboard/NavLink';

export default function NavShelf(props: { isOpen: boolean }) {
    const toolHistory = useContext(ToolHistoryContext);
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
                        <NavLink
                            route={homeLink}
                            icon={homeLink.icon}
                            showIcon
                            end
                        />
                    </li>
                    <li>
                        {/* The placeholder is display-only; it is never stored as a record */}
                        <NavGroup
                            name={'Recent Tools'}
                            routes={toolHistory.history()}
                            fallback={'No History'}
                        />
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
                                <For each={section.items}>
                                    {(item) => (
                                        <li>
                                            <Show
                                                when={asGroup(item)}
                                                fallback={
                                                    <NavLink
                                                        route={
                                                            item as NavLinkItem
                                                        }
                                                        icon={item.icon}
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
                        </section>
                    )}
                </For>
            </aside>
        </nav>
    );
}
