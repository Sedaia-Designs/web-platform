import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';

export type ButtonProps = JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
    /** Apply the shared button style. */
    emboss?: boolean;
};

/** A native button that forwards Solid's standard button attributes. */
export function Button(props: ButtonProps): JSX.Element {
    const buttonProps = omit(props, 'class', 'emboss', 'children');
    const className = () =>
        [String(props.class ?? '').trim(), props.emboss ? 'button' : '']
            .filter(Boolean)
            .join(' ');
    return (
        <button {...buttonProps} class={className()}>
            {props.children}
        </button>
    );
}
