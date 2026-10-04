import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';

export type HrefProps = JSX.AnchorHTMLAttributes<HTMLAnchorElement> & {
    /** Override whether the destination should use external-link defaults. */
    external?: boolean;
    /** Render the link with the button style. */
    emboss?: boolean;
};

const externalUrlPattern = /^(?:https?:)?\/\//i;

export function Anchor(props: HrefProps) {
    const anchorProps = omit(
        props,
        'external',
        'emboss',
        'href',
        'target',
        'rel',
        'class',
        'children',
    );
    const isExternal = () =>
        props.external ??
        externalUrlPattern.test(
            typeof props.href === 'string' ? props.href : '',
        );
    const target = () => props.target ?? (isExternal() ? '_blank' : undefined);
    const rel = () =>
        props.rel ??
        (target() === '_blank' ? 'noopener noreferrer' : undefined);
    const className = () =>
        [String(props.class ?? '').trim(), props.emboss ? 'button' : 'link']
            .filter(Boolean)
            .join(' ');

    return (
        <a
            {...anchorProps}
            href={props.href}
            target={target()}
            rel={rel()}
            class={className()}
        >
            {props.children}
        </a>
    );
}
