import {JSX} from "@solidjs/web";
import {IconBundle} from "../media/icon-bundle.js";
import type {IconNames} from "../media/icon-bundle.js";
import {Show} from "solid-js";

type RouteContainerProps = {
  children: JSX.Element
}

export function RouteContainer(props: RouteContainerProps) {
  return (
    <nav class="router">
      {props.children}
    </nav>
  )
}

type RouteItemProps = {
  name: string
  icon?: IconNames
  href: string
}

export function RouteItem(props: RouteItemProps) {
  return <div class={"route-item"}>
    {props.name}
    <Show when={props.icon} keyed>
      {(icon) => <IconBundle name={icon} />}
    </Show>
  </div>
}
