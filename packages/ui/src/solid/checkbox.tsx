// A real <input type="checkbox"> laid invisibly over a drawn box, so forms, labels, keyboard,
// validation and screen readers behave exactly as native while the look is fully custom. Every
// input attribute and event goes to the input; `class` and `style` go to the outer label. The
// look lives in ../styles/_checkbox.scss, which the app must load.
import type { JSX } from '@solidjs/web';
import { createEffect, omit } from 'solid-js';

export type CheckboxProps = Omit<
    JSX.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'children'
> & {
    /** The label text; omit it and pass `aria-label` for a bare box. */
    children?: JSX.Element;
    /**
     * Shows the mixed state. Like the native property, a click clears it in the DOM, so set it
     * back to false in `onChange` to keep it in sync.
     */
    indeterminate?: boolean;
};

export function Checkbox(props: CheckboxProps) {
    const rest = omit(
        props,
        'children',
        'indeterminate',
        'class',
        'style',
        'ref',
    );
    let input: HTMLInputElement | undefined;

    // `indeterminate` has no HTML attribute, only a DOM property
    createEffect(
        () => props.indeterminate ?? false,
        (mixed) => {
            if (input) input.indeterminate = mixed;
        },
    );

    return (
        <label class={['checkbox', props.class]} style={props.style}>
            <span class={'checkbox-control'}>
                <input
                    {...rest}
                    ref={[(el: HTMLInputElement) => (input = el), props.ref]}
                    type={'checkbox'}
                    class={'checkbox-input'}
                />
                <svg
                    class={'checkbox-mark'}
                    viewBox={'0 0 16 16'}
                    aria-hidden={'true'}
                >
                    <path class={'checkbox-check'} d={'M3.5 8.5l3 3 6-7'} />
                    <path class={'checkbox-dash'} d={'M4 8h8'} />
                </svg>
            </span>
            {props.children}
        </label>
    );
}
