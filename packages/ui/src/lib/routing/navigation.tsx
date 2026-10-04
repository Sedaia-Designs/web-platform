import { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import { Anchor } from './anchor.js';

export function RouteContainer(props: JSX.HTMLAttributes<HTMLElement>) {
    return <nav {...props}>{props.children}</nav>;
}

type RouteItemProps = Omit<
    JSX.AnchorHTMLAttributes<HTMLAnchorElement>,
    'children'
> & {
    children: JSX.Element;
};

export function RouteItem(props: RouteItemProps) {
    const anchorProps = omit(props, 'children', 'class');

    return (
        <Anchor {...anchorProps} class={`route-item ${props.class ?? ''}`}>
            {props.children}
        </Anchor>
    );
}
