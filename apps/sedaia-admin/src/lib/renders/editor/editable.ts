import { createSignal } from 'solid-js';

/** A text field's value, tracked against the saved value it started from. */
export interface Editable {
    value: () => string;
    set: (value: string) => void;
    modified: () => boolean;
    reset: () => void;
}

/**
 * Tracks a text field's value against its saved value.
 *
 * @param saved The saved value; the field resets to it whenever it changes. `undefined` while
 *     nothing is saved yet, as in a new render: the field starts empty and has nothing to reset to.
 */
export function createEditable(saved: () => string | undefined): Editable {
    const [value, setValue] = createSignal(() => saved() ?? '');
    return {
        value,
        set: (next) => {
            setValue(next);
        },
        modified: () => {
            const current = saved();
            return current !== undefined && value() !== current;
        },
        reset: () => {
            setValue(saved() ?? '');
        },
    };
}
