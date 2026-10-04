import type { JSX } from '@solidjs/web';

export type ButtonProps = JSX.ButtonHTMLAttributes<HTMLButtonElement>;

/** A native button that accepts Solid's standard button attributes and children. */
export function Button(props: ButtonProps): JSX.Element {
    return <button {...props}>{props.children}</button>;
}
