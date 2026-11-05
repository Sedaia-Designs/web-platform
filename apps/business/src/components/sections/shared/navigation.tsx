import { IconBundle } from '@sedaia/icons/solid';
import { RouteContainer, RouteItem } from '@sedaia/ui';
import { paths } from '~/router';
import { createSignal, flush, For, type Component } from 'solid-js';
import ProductsSubrouter from '~/components/subrouters/products-subrouter';
import CreationsSubRouter from '~/components/subrouters/creations-subrouter';
import OtherSitesSubrouter from '~/components/subrouters/other-sites-subrouter';

interface NavigationRoute {
    name: string;
    href: string;
    subrouter?: Component<{ onClose: () => void }>;
}

const routes: Record<string, NavigationRoute> = {
    home: {
        name: 'Home',
        href: paths(),
    },
    projects: {
        name: 'Products',
        href: paths.products(),
        subrouter: ProductsSubrouter,
    },
    creations: {
        name: 'Creations',
        href: paths.creations(),
        subrouter: CreationsSubRouter,
    },
    otherSites: {
        name: 'Explore',
        href: paths.explore(),
        subrouter: OtherSitesSubrouter,
    },
    contact: {
        name: 'Contact',
        href: paths.contact(),
    },
} satisfies Record<string, NavigationRoute>;

const navigationRoutes: NavigationRoute[] = Object.values(routes);
const subrouterRoutes = navigationRoutes.filter(
    (
        route,
    ): route is NavigationRoute & {
        subrouter: Component<{ onClose: () => void }>;
    } => route.subrouter !== undefined,
);

export default function Navigation() {
    const [navExpanded, setNavExpanded] = createSignal(false);
    const [activeSubrouter, setActiveSubrouter] = createSignal(0);
    let expandedRouterElement: HTMLElement | undefined;
    // The ribbon link that opened the panel, so Escape can return focus to it.
    let triggerElement: HTMLElement | undefined;

    function closeSubrouter() {
        setNavExpanded(false);
    }

    function subrouterIndex(route: NavigationRoute) {
        return subrouterRoutes.indexOf(
            route as (typeof subrouterRoutes)[number],
        );
    }

    function updateSubrouter(route: NavigationRoute) {
        const index = subrouterIndex(route);
        if (index === -1) {
            closeSubrouter();
            return;
        }
        setActiveSubrouter(index);
        setNavExpanded(true);
    }

    function isPanelOpen(route: NavigationRoute) {
        return navExpanded() && activeSubrouter() === subrouterIndex(route);
    }

    function panelLinks(): HTMLAnchorElement[] {
        const panel = expandedRouterElement?.querySelectorAll<HTMLElement>(
            '.expanded-router__panel',
        )[activeSubrouter()];
        return Array.from(panel?.querySelectorAll('a') ?? []);
    }

    function openFromFocus(event: FocusEvent, route: NavigationRoute) {
        triggerElement = event.currentTarget as HTMLElement;
        updateSubrouter(route);
    }

    // ArrowDown on a ribbon link with a panel moves focus to the panel's first link.
    function onRibbonKeyDown(event: KeyboardEvent, route: NavigationRoute) {
        if (event.key !== 'ArrowDown' || subrouterIndex(route) === -1) return;
        event.preventDefault();
        triggerElement = event.currentTarget as HTMLElement;
        updateSubrouter(route);
        // Apply the panel's `inert` change before focusing inside it.
        flush();
        panelLinks()[0]?.focus();
    }

    function onPanelKeyDown(event: KeyboardEvent) {
        const links = panelLinks();
        const current = links.indexOf(event.target as HTMLAnchorElement);
        if (current === -1) return;
        const next = {
            ArrowDown: (current + 1) % links.length,
            ArrowUp: (current - 1 + links.length) % links.length,
            Home: 0,
            End: links.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        links[next].focus();
    }

    function onNavigationKeyDown(event: KeyboardEvent) {
        if (event.key !== 'Escape' || !navExpanded()) return;
        event.preventDefault();
        // Refocusing the trigger reopens its panel, so close afterwards.
        triggerElement?.focus();
        closeSubrouter();
    }

    function onNavigationFocusOut(event: FocusEvent) {
        const navigation = event.currentTarget as HTMLElement;
        if (!navigation.contains(event.relatedTarget as Node | null)) {
            closeSubrouter();
        }
    }

    return (
        <section
            id={'navigation'}
            data-expanded={navExpanded()}
            onMouseLeave={closeSubrouter}
            onKeyDown={onNavigationKeyDown}
            onFocusOut={onNavigationFocusOut}
        >
            <div class={'nav-ribbon'}>
                <a class={'logo-link'} href={'/'}>
                    <div class={'logo-link__text'}>
                        <img src={'/vectors/sedaia-logo.svg'} alt={'Logo'} />
                    </div>
                </a>
                <RouteContainer>
                    <For each={navigationRoutes}>
                        {(route) => (
                            <RouteItem
                                href={route.href}
                                onMouseEnter={() => updateSubrouter(route)}
                                onFocus={(event) => openFromFocus(event, route)}
                                onKeyDown={(event) =>
                                    onRibbonKeyDown(event, route)
                                }
                                aria-expanded={
                                    route.subrouter
                                        ? isPanelOpen(route)
                                            ? 'true'
                                            : 'false'
                                        : undefined
                                }
                                aria-controls={
                                    route.subrouter
                                        ? `expanded-router-panel-${subrouterIndex(route)}`
                                        : undefined
                                }
                                aria-describedby={
                                    route.subrouter
                                        ? 'navigation-subrouter-hint'
                                        : undefined
                                }
                            >
                                {route.name}
                                {/^https?:\/\//.test(route.href) && (
                                    <span aria-hidden="true"> ↗</span>
                                )}
                            </RouteItem>
                        )}
                    </For>

                    {/* This must be the last item on the navigation bar*/}
                    <RouteItem
                        href={'https://sakura-sedaia.com'}
                        class={'portfolio-link'}
                        onMouseEnter={closeSubrouter}
                        onFocus={closeSubrouter}
                    >
                        <div class={'portfolio-link__text'}>
                            Portfolio
                            <IconBundle name={'heart-book'} />
                        </div>
                    </RouteItem>
                </RouteContainer>
                <span
                    id={'navigation-subrouter-hint'}
                    class={'visually-hidden'}
                >
                    Press the down arrow key to open this menu.
                </span>
            </div>

            <aside
                ref={(element) => (expandedRouterElement = element)}
                class={'expanded-router'}
                inert={!navExpanded()}
                onKeyDown={onPanelKeyDown}
            >
                <div
                    class={'expanded-router__track'}
                    style={{
                        transform: `translateY(${-activeSubrouter() * 100}%)`,
                    }}
                >
                    <For each={subrouterRoutes}>
                        {(route, index) => {
                            const Subrouter = route.subrouter;
                            return (
                                <div
                                    id={`expanded-router-panel-${index()}`}
                                    class={'expanded-router__panel'}
                                    inert={activeSubrouter() !== index()}
                                >
                                    <Subrouter onClose={closeSubrouter} />
                                </div>
                            );
                        }}
                    </For>
                </div>
            </aside>
        </section>
    );
}
