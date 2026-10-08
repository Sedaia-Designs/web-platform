import { RouteItem } from '@sedaia/ui';
import { createSignal, For } from 'solid-js';
import { JSX } from '@solidjs/web';

interface RouteProps extends JSX.AnchorHTMLAttributes<HTMLAnchorElement> {
    previewPane: JSX.Element;
}

interface SubRouterProps extends JSX.HTMLAttributes<HTMLDivElement> {
    baseRoute: string;
    routes: Record<string, RouteProps>;
    hoverPreview?: JSX.Element;
    onClose: () => void;
    onHover?: () => void;
}

/**
 * Renders a sub-router component with a list of routes and nested children.
 *
 * @param {Object} props - The properties object.
 * @param {string} props.baseRoute - The base route for constructing route paths.
 * @param {Object} props.routes - An object containing route definitions, where keys are route names and values are route details.
 * @param {Function} props.onClose - Closes the expanded navigation.
 * @param {JSX.Element} [props.children] - Optional nested children to render inside the sub-router.
 * @return {JSX.Element} A JSX element containing the sub-router structure with route links and nested content.
 */
export default function SubRouter(props: SubRouterProps): JSX.Element {
    const [selectedRoute, setSelectedRoute] = createSignal<string | null>(null);

    function selectRoute(key: string) {
        setSelectedRoute(key);
        props.onHover?.();
    }
    const routeText = `${props.baseRoute.charAt(1).toUpperCase()}${props.baseRoute.slice(2)}`
    return (
        <div class={'expanded-router__content'}>
            <ul>
                <li>
                    <RouteItem
                        href={props.baseRoute}
                        onClick={() => props.onClose()}
                        onMouseEnter={() => setSelectedRoute(null)}
                        onFocus={() => setSelectedRoute(null)}
                    >
                        {routeText}
                    </RouteItem>
                </li>
                <For each={Object.entries(props.routes)}>
                    {([key, route]) => (
                        <li>
                            <RouteItem
                                href={props.baseRoute + route.href}
                                onClick={() => props.onClose()}
                                onMouseEnter={() => selectRoute(key)}
                                onFocus={() => selectRoute(key)}
                            >
                                {key}
                            </RouteItem>
                        </li>
                    )}
                </For>
            </ul>
            <div class={'expanded-router__content__extras'}>
                <div
                    class={'expanded-router__preview'}
                    data-active={selectedRoute() === null}
                    aria-hidden={selectedRoute() !== null ? 'true' : 'false'}
                    inert={selectedRoute() !== null}
                >
                    {props.hoverPreview ?? props.children}
                </div>
                <For each={Object.entries(props.routes)}>
                    {([key, route]) => (
                        <div
                            class={'expanded-router__preview'}
                            data-active={selectedRoute() === key}
                            aria-hidden={
                                selectedRoute() !== key ? 'true' : 'false'
                            }
                            inert={selectedRoute() !== key}
                        >
                            {route.previewPane}
                        </div>
                    )}
                </For>
            </div>
        </div>
    );
}
