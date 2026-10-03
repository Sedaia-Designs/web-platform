import {RouteItem} from "@sedaia/ui";
import {For} from "solid-js";
import {JSX} from "@solidjs/web";

interface SubRouterProps extends JSX.HTMLAttributes<HTMLDivElement> {
    baseRoute: string
    routes: Record<string, JSX.AnchorHTMLAttributes<HTMLAnchorElement>>
    onClose: () => void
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
    return (
        <div class={"expanded-router__content"}>
            <ul>
                <li><RouteItem href={props.baseRoute} onClick={() => props.onClose()}>Index</RouteItem></li>
                <For each={Object.entries(props.routes)}>
                    {([key, route]) => <li>
                        <RouteItem href={props.baseRoute + route.href} onClick={() => props.onClose()}>{key}</RouteItem>
                    </li>}
                </For>
            </ul>
            <div class={"expanded-router__content__extras"}>
                {props.children}
            </div>
            <button type={"button"} onClick={() => props.onClose()} aria-label={"Close subrouter"}>Close Sub Router</button>
        </div>
    )
}
