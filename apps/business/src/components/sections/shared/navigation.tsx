import {IconBundle, RouteContainer, RouteItem} from "@sedaia/ui";
import {paths} from "~/router";

export default function Navigation() {
    return (
        <div class={"nav-ribbon"}>
            <a class={"logo-link"} href={"/"}>
                <div class={"logo-link__text"}>
                    <img src={"/images/icon/sedaia-logo.svg"} alt={"Logo"} />
                </div>
            </a>
            <RouteContainer>
                <RouteItem href={paths()}>Home</RouteItem>
                <RouteItem href={paths.users()}>Users</RouteItem>

                {/* This must be the last item on the navigation bar*/}
                <RouteItem href={"https://sakura-sedaia.com"} class={"portfolio-link"}>
                    <div class={"portfolio-link__text"}>
                        Portfolio
                        <IconBundle name={"heart-book"} />
                    </div>
                </RouteItem>
            </RouteContainer>
        </div>
    )
}
