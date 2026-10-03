import {IconBundle, RouteContainer, RouteItem} from "@sedaia/ui";
import {paths} from "~/router";
import {createSignal} from "solid-js";
import {JSX} from "@solidjs/web";
import ProjectsSubRouter from "~/components/sections/projects/projects-subrouter";

export default function Navigation() {
    const [navExpanded, setNavExpanded] = createSignal(false)
    const [routeComponent, setRouteComponent] = createSignal<JSX.Element | null>(null)

    function closeSubrouter() {
        setNavExpanded(false)
        setRouteComponent(null)
    }

    function updateSubrouter(component: JSX.Element) {
        const expanded = component !== null && !navExpanded()
        setRouteComponent(() => component)
        setNavExpanded(expanded)
    }

    return (
        <section id={"navigation"} data-expanded={navExpanded()}>
            <div class={"nav-ribbon"}>
                <a class={"logo-link"} href={"/"}>
                    <div class={"logo-link__text"}>
                        <img src={"/images/icon/sedaia-logo.svg"} alt={"Logo"} />
                    </div>
                </a>
                <RouteContainer>
                    <RouteItem href={paths()}>Home</RouteItem>
                    <RouteItem href={paths.users()}>Users</RouteItem>
                    <RouteItem onClick={() => updateSubrouter(<ProjectsSubRouter onClose={closeSubrouter} />)}>Projects</RouteItem>

                    {/* This must be the last item on the navigation bar*/}
                    <RouteItem href={"https://sakura-sedaia.com"} class={"portfolio-link"}>
                        <div class={"portfolio-link__text"}>
                            Portfolio
                            <IconBundle name={"heart-book"} />
                        </div>
                    </RouteItem>
                </RouteContainer>
            </div>

            <aside class={"expanded-router"}>{routeComponent()}</aside>
        </section>
    )
}
