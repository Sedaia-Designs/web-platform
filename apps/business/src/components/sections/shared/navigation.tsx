import { IconBundle, RouteContainer, RouteItem } from '@sedaia/ui';
import { paths } from '~/router';
import { createSignal, For, type Component } from 'solid-js';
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
        href: '/explore',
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

    function closeSubrouter() {
        setNavExpanded(false);
    }

    function updateSubrouter(route: NavigationRoute) {
        const index = subrouterRoutes.indexOf(
            route as (typeof subrouterRoutes)[number],
        );
        if (index === -1) {
            closeSubrouter();
            return;
        }
        setActiveSubrouter(index);
        setNavExpanded(true);
    }

    return (
        <section
            id={'navigation'}
            data-expanded={navExpanded()}
            onMouseLeave={closeSubrouter}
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
                        onMouseEnter={() =>
                            updateSubrouter({
                                name: 'Portfolio',
                                href: 'https://sakura-sedaia.com',
                            })
                        }
                    >
                        <div class={'portfolio-link__text'}>
                            Portfolio
                            <IconBundle name={'heart-book'} />
                        </div>
                    </RouteItem>
                </RouteContainer>
            </div>

            <aside class={'expanded-router'} inert={!navExpanded()}>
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
