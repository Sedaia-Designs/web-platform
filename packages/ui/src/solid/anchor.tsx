// The Solid counterpart of ../svelte/components/routing/Anchor.svelte; both take their `target` and
// `rel` defaults from ../href.ts. Use it for links outside the router; for in-app navigation, use
// @solidjs/router's `A`. The `.link` and `.button` looks live in ../styles/app.scss.
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import { anchorTargetRel } from '../href.ts';

export type AnchorProps = JSX.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    /** Override whether the destination uses external-link defaults (new tab, `noopener`). */
    external?: boolean;
    /** Render the link with the glass button style. */
    emboss?: boolean;
};

export function Anchor(props: AnchorProps) {
    const rest = omit(
        props,
        'href',
        'external',
        'emboss',
        'target',
        'rel',
        'class',
        'children',
    );
    const defaults = () =>
        anchorTargetRel({
            href: props.href,
            external: props.external,
            target: props.target,
            rel: props.rel,
        });

    return (
        <a
            {...rest}
            href={props.href}
            target={defaults().target}
            rel={defaults().rel}
            class={[props.class, props.emboss ? 'button' : 'link']}
        >
            {props.children}
        </a>
    );
}
