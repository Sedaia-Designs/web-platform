// Rune-backed state for data loaded in the browser, such as a catalog on a prerendered page.

export interface ResourceOptions {
    /** Reloads the data on this interval while the owning component is mounted */
    refreshInterval?: number;
}

export interface Resource<T> {
    /** The latest loaded data; kept when a later refresh fails */
    readonly data: T | undefined;
    /** What the latest load rejected with; cleared when a load succeeds */
    readonly error: unknown;
    /** Whether a load is in flight */
    readonly loading: boolean;
    /** Loads the data again */
    refresh(): Promise<void>;
}

/**
 * Loads data when the owning component mounts, so it never runs while prerendering. Call it
 * during component initialisation. Reactive state the fetcher reads synchronously is tracked, so
 * the data reloads when it changes (e.g. a prop naming what to load). Only the latest load updates
 * the state.
 */
export function createResource<T>(
    fetcher: () => Promise<T>,
    options: ResourceOptions = {},
): Resource<T> {
    let data = $state<T>();
    let error = $state<unknown>();
    let loading = $state(false);
    let latest = 0;

    async function load(promise: Promise<T>) {
        const id = ++latest;
        loading = true;
        try {
            const result = await promise;
            if (id !== latest) return;
            data = result;
            error = undefined;
        } catch (cause) {
            if (id === latest) error = cause;
        } finally {
            if (id === latest) loading = false;
        }
    }

    $effect(() => {
        // The fetcher is called synchronously here, so its reactive reads become dependencies
        void load(fetcher());
        if (!options.refreshInterval) return;
        const interval = window.setInterval(
            () => void load(fetcher()),
            options.refreshInterval,
        );
        return () => window.clearInterval(interval);
    });

    return {
        get data() {
            return data;
        },
        get error() {
            return error;
        },
        get loading() {
            return loading;
        },
        refresh: () => load(fetcher()),
    };
}
