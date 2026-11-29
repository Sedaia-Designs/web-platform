import { createSignal, For, Show, untrack, useContext } from 'solid-js';
import { useLinkState, useLocation } from '@solidjs/router';
import { IconBundle, type IconName } from '@sedaia/icons/solid';
import { Anchor } from '@sedaia/ui/solid';
import { ToolHistoryContext } from '~/lib/tool-history';
import { paths } from '~/router';

/** A route the shelf links to. */
interface NavRoute {
    name: string;
    path: string;
}

/** A top-level link, shown beside the groups with its own icon. */
interface NavLinkItem extends NavRoute {
    icon?: IconName;
}

/** A collapsible menu holding the routes of one area. */
interface NavGroupItem {
    name: string;
    icon?: IconName;
    routes: NavRoute[];
}

type NavItem = NavLinkItem | NavGroupItem;

/** A run of items under a heading. The heading only labels the section; it is not a link. */
interface NavSection {
    heading?: string;
    items: NavItem[];
}

const home: NavLinkItem = {
    name: 'Dashboard',
    icon: 'quick-access',
    path: String(paths.dashboard()),
};

const sections: NavSection[] = [
    {
        heading: 'Asset Management',
        items: [
            {
                name: 'Media',
                icon: 'image-management',
                routes: [
                    {
                        name: 'Renders',
                        path: String(paths.dashboard.renders()),
                    },
                ],
            },
        ],
    },
];

function asGroup(item: NavItem): NavGroupItem | undefined {
    return 'routes' in item ? item : undefined;
}

/** Whether `pathname` is `path` or a page under it. */
function isWithin(pathname: string, path: string): boolean {
    return pathname === path || pathname.startsWith(`${path}/`);
}

/** Keeps every row's label in line, whether or not it has an icon. */
function ItemIcon(props: { name?: IconName }) {
    return (
        <span class={'nav-icon'}>
            <Show when={props.name}>
                {(name) => <IconBundle name={name()} />}
            </Show>
        </span>
    );
}

function NavLink(props: {
    route: NavRoute;
    icon?: IconName;
    showIcon?: boolean;
    /** Mark the link active only on its own page, not on the pages under it. */
    end?: boolean;
}) {
    // Options are read once, when the link is made
    const link = useLinkState(() => props.route.path, {
        end: untrack(() => props.end),
    });

    return (
        <Anchor
            href={props.route.path}
            class={'nav-row'}
            data-active={link.active() || undefined}
            aria-current={link.current() ? 'page' : undefined}
        >
            <Show when={props.showIcon}>
                <ItemIcon name={props.icon} />
            </Show>
            <span class={'nav-label'}>{props.route.name}</span>
        </Anchor>
    );
}

/**
 * A collapsible menu. It opens by itself when the location moves into one of its routes and
 * otherwise keeps whatever the user last chose.
 */
function NavGroup(props: {
    name: string;
    icon?: IconName;
    routes: NavRoute[];
    fallback?: string;
}) {
    const location = useLocation();
    const containsCurrent = () =>
        props.routes.some((route) => isWithin(location.pathname, route.path));
    const [isOpen, setOpen] = createSignal<boolean>(
        (wasOpen) => !!wasOpen || containsCurrent(),
    );
    // The id is fixed once the group is made; its name doesn't change
    const panelId = untrack(
        () => `nav-group-${props.name.toLowerCase().replace(/\W+/g, '-')}`,
    );

    return (
        <div class={'nav-group'} data-open={isOpen() || undefined}>
            <button
                type={'button'}
                class={'nav-row'}
                aria-expanded={isOpen() ? 'true' : 'false'}
                aria-controls={panelId}
                data-active={containsCurrent() || undefined}
                onClick={() => setOpen(!isOpen())}
            >
                <ItemIcon name={props.icon} />
                <span class={'nav-label'}>{props.name}</span>
                <IconBundle name={'arrow-down'} class={'nav-chevron'} />
            </button>
            {/* inert while collapsed, so its hidden links can't be tabbed to */}
            <div id={panelId} class={'nav-group-panel'} inert={!isOpen()}>
                <ul class={'nav-group-routes'}>
                    <For
                        each={props.routes}
                        keyed={(route) => route.path}
                        fallback={
                            <Show when={props.fallback}>
                                {(text) => <li class={'empty'}>{text()}</li>}
                            </Show>
                        }
                    >
                        {(route) => (
                            <li>
                                <NavLink route={route()} />
                            </li>
                        )}
                    </For>
                </ul>
            </div>
        </div>
    );
}

export default function NavShelf(props: { isOpen: boolean }) {
    const toolHistory = useContext(ToolHistoryContext);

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
                        <NavLink route={home} icon={home.icon} showIcon end />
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
                <For each={sections}>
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
