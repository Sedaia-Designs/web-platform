// Rune-backed state for an on-demand request, such as a form submission or a button action.

export interface Request<Args extends unknown[], T> {
    /** The last successful result; cleared when a new run starts */
    readonly data: T | undefined;
    /** What the last run rejected with; cleared when a new run starts */
    readonly error: unknown;
    readonly pending: boolean;
    /** Starts a run; resolves with its result, or `undefined` if it failed or was superseded */
    run(...args: Args): Promise<T | undefined>;
}

/**
 * Wraps an async function in reactive `data`, `error` and `pending` state. Only the latest run
 * updates the state, so an earlier, slower response never overwrites a newer one.
 */
export function createRequest<Args extends unknown[], T>(
    fn: (...args: Args) => Promise<T>,
): Request<Args, T> {
    let data = $state<T>();
    let error = $state<unknown>();
    let pending = $state(false);
    let latest = 0;

    return {
        get data() {
            return data;
        },
        get error() {
            return error;
        },
        get pending() {
            return pending;
        },
        async run(...args) {
            const id = ++latest;
            data = undefined;
            error = undefined;
            pending = true;
            try {
                const result = await fn(...args);
                if (id !== latest) return undefined;
                data = result;
                return result;
            } catch (cause) {
                if (id === latest) error = cause;
                return undefined;
            } finally {
                if (id === latest) pending = false;
            }
        },
    };
}
