import { createSignal, For, Show, untrack } from 'solid-js';
import { useLocation } from '@solidjs/router';
import { IconBundle, type IconName } from '@sedaia/icons/solid';
import { isWithin } from '~/lib/dashboard';
import type { NavRoute } from '~/types';
import NavLink, { ItemIcon } from '~/components/dashboard/NavLink';

/**
 * A collapsible menu. It opens by itself when the location moves into one of its routes and
 * otherwise keeps whatever the user last chose.
 */
export default function NavGroup(props: {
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
