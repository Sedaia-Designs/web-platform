import { createSignal } from 'solid-js';

/** A field's value, tracked against the saved value it started from. */
export interface Editable<T = string> {
    value: () => T;
    set: (value: T) => void;
    /** Whether the value differs from the saved one; never, while nothing is saved. */
    modified: () => boolean;
    /**
     * Whether the value differs from the saved one, or while nothing is saved, from the empty
     * value: whether a save would change anything.
     */
    changed: () => boolean;
    reset: () => void;
}

/** How a non-text field is empty and compared. */
export interface EditableOptions<T> {
    /** The value a field starts from while nothing is saved. */
    empty: T;
    /** Whether two values are the same; `===` when left out. */
    equals?: (a: T, b: T) => boolean;
}

/**
 * Tracks a field's value against its saved value.
 *
 * @param saved The saved value; the field resets to it whenever it changes. `undefined` while
 *     nothing is saved yet, as in a new render: the field starts empty and has nothing to reset to.
 * @param options The empty value and comparison, for a field that isn't text.
 */
export function createEditable(
    saved: () => string | undefined,
): Editable<string>;
export function createEditable<T>(
    saved: () => T | undefined,
    options: EditableOptions<T>,
): Editable<T>;
export function createEditable<T>(
    saved: () => T | undefined,
    options: EditableOptions<T> = { empty: '' as T },
): Editable<T> {
    const { empty } = options;
    const equals = options.equals ?? ((a: T, b: T) => a === b);
    // A function value would be read as an updater, so the value is always wrapped
    const [value, setValue] = createSignal(() => saved() ?? empty);
    const modified = () => {
        const current = saved();
        return current !== undefined && !equals(value(), current);
    };
    return {
        value,
        set: (next) => {
            setValue(() => next);
        },
        modified,
        changed: () =>
            saved() === undefined ? !equals(value(), empty) : modified(),
        reset: () => {
            setValue(() => saved() ?? empty);
        },
    };
}
