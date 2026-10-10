import {JSX} from "@solidjs/web";
import {IconBundle, IconNames} from "../media/icon-bundle.js";
import {omit} from "solid-js";

type GridProps = Omit<
    JSX.HTMLAttributes<HTMLDivElement>,
    'children'
> & {
    children: JSX.Element
}

export function Grid(props: GridProps) {
    const gridProps = omit(props, "class", "children")

    return (
        <div {...gridProps} class={`grid-container ${props.class ?? ''}`}>
            {props.children}
        </div>
    );
}

type GridItemWithIconProps = {
    title: JSX.Element | string;
    icon: IconNames;
    description: JSX.Element | string;

}

export function GridItemWithIcon(props: GridItemWithIconProps) {
    return (
        <div class={'grid-item'}>
            <IconBundle name={props.icon} />
            <h3>
                {props.title}
            </h3>
            <p>{props.description}</p>
        </div>
    );
}

type GridItemProps = {
    title: JSX.Element | string;
    description: JSX.Element | string;

}

export function GridItem(props: GridItemProps) {
    return (
        <div class={'grid-item'}>
            <h3>
                {props.title}
            </h3>
            <p>{props.description}</p>
        </div>
    );
}