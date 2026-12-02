// Signal-backed state for an on-demand request, such as a form submission or a button action.
// For data a component reads, use Solid 2's async `createMemo` under a `<Loading>` boundary.

import { createSignal, type Accessor } from 'solid-js';

export interface Request<Args extends unknown[], T> {
    /** The last successful result; cleared when a new run starts */
    data: Accessor<T | undefined>;
    /** What the last run rejected with; cleared when a new run starts */
    error: Accessor<unknown>;
    pending: Accessor<boolean>;
    /** Starts a run; resolves with its result, or `undefined` if it failed or was superseded */
    run(...args: Args): Promise<T | undefined>;
    /** Clears `data` and `error`, such as when a dialog reopens; a run in flight still updates them */
    reset(): void;
}

/**
 * Wraps an async function in `data`, `error` and `pending` signals. Only the latest run updates
 * them, so an earlier, slower response never overwrites a newer one.
 */
export function createRequest<Args extends unknown[], T>(
    fn: (...args: Args) => Promise<T>,
): Request<Args, T> {
    const [data, setData] = createSignal<T>();
    const [error, setError] = createSignal<unknown>();
    const [pending, setPending] = createSignal(false);
    let latest = 0;

    return {
        data,
        error,
        pending,
        async run(...args) {
            const id = ++latest;
            // Setters take updater functions, so values are always wrapped in one
            setData(() => undefined);
            setError(() => undefined);
            setPending(true);
            try {
                const result = await fn(...args);
                if (id !== latest) return undefined;
                setData(() => result);
                return result;
            } catch (cause) {
                if (id === latest) setError(() => cause);
                return undefined;
            } finally {
                if (id === latest) setPending(false);
            }
        },
        reset() {
            setData(() => undefined);
            setError(() => undefined);
        },
    };
}
