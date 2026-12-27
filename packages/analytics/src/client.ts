import {
    type AnalyticsBatch,
    type AnalyticsEvent,
    EVENTS_PATH,
    MAX_BATCH_EVENTS,
    normalizeEvent,
    normalizePath,
} from './protocol.js';

/**
 * Sends one batch's JSON body to `url`. `unloading` is true when the page is being hidden or
 * closed, when only `navigator.sendBeacon` or a `keepalive` fetch is sure to get through.
 * Resolve to `false`, or throw, when the batch wasn't accepted.
 */
export type Transport = (
    url: string,
    body: string,
    context: { unloading: boolean },
) => boolean | Promise<boolean>;

export interface AnalyticsOptions {
    /**
     * The API's origin, such as `https://api.sedaia-designs.org`, or `''` to send to the page's
     * own origin through a dev proxy. The events go to its {@link EVENTS_PATH}.
     */
    api: string;
    /** `false` makes every call a no-op, for example until a visitor agrees. Default `true`. */
    enabled?: boolean;
    /**
     * Turns tracking off when the browser sends Global Privacy Control or Do Not Track.
     * Default `true`.
     */
    respectPrivacySignals?: boolean;
    /** How long an event may wait to be batched with others, in milliseconds. Default 5000. */
    flushInterval?: number;
    /** Events per request, up to {@link MAX_BATCH_EVENTS} (the default). */
    batchSize?: number;
    /** The current page's path for events that don't give one. Default `location.pathname`. */
    path?: () => string | undefined;
    /** Replaces the default `sendBeacon` and `fetch` transport, for tests or other runtimes. */
    transport?: Transport;
    /**
     * Called with every dropped event or failed send. Analytics never throws into the app, and a
     * batch that fails isn't retried.
     */
    onError?: (error: Error) => void;
}

/** Optional details of a {@link Analytics.track} call. */
export type TrackDetails = Omit<AnalyticsEvent, 'name'>;

export interface Analytics {
    /** Whether events are being sent: false when disabled, opted out or outside a browser. */
    readonly enabled: boolean;
    /** Queues an event. It is sent within `flushInterval`, or sooner when a batch fills. */
    track(name: string, details?: TrackDetails): void;
    /** Sends every queued event now. Resolves once the requests finish; never rejects. */
    flush(): Promise<void>;
    /** Sends what is queued and stops listening to the page. Later calls do nothing. */
    destroy(): void;
}

const DEFAULT_FLUSH_INTERVAL = 5_000;

/** Whether the browser asks not to be tracked: Global Privacy Control or Do Not Track. */
export function privacySignalSet(): boolean {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    return nav.globalPrivacyControl === true || nav.doNotTrack === '1';
}

/**
 * The default transport. While the page unloads it uses `navigator.sendBeacon`, falling back to
 * a `keepalive` fetch; otherwise a plain fetch. Both send `text/plain`, which a browser sends
 * cross-origin without a CORS preflight, and never send cookies.
 */
export const beaconTransport: Transport = async (url, body, { unloading }) => {
    if (
        unloading &&
        typeof navigator !== 'undefined' &&
        typeof navigator.sendBeacon === 'function'
    ) {
        const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(url, blob)) return true;
    }
    const response = await fetch(url, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        credentials: 'omit',
        keepalive: unloading,
    });
    return response.ok;
};

function toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
}

/** An {@link Analytics} that does nothing, for servers and visitors who opted out. */
function disabledAnalytics(): Analytics {
    return {
        enabled: false,
        track() {},
        flush: () => Promise.resolve(),
        destroy() {},
    };
}

/**
 * Creates an analytics client. Events are queued, batched and sent to the API; a hidden or
 * closing page flushes the queue with `sendBeacon`. It works the same in every framework: call
 * it once in the browser, for example in a root layout's mount hook, and share the result.
 *
 * Outside a browser it answers a no-op client unless `transport` is given, so it is safe to
 * call during server-side rendering.
 */
export function createAnalytics(options: AnalyticsOptions): Analytics {
    const inBrowser = typeof window !== 'undefined';
    const transport = options.transport ?? (inBrowser ? beaconTransport : null);
    if (
        options.enabled === false ||
        transport === null ||
        ((options.respectPrivacySignals ?? true) && privacySignalSet())
    )
        return disabledAnalytics();

    const url = `${options.api.replace(/\/+$/, '')}${EVENTS_PATH}`;
    const flushInterval = options.flushInterval ?? DEFAULT_FLUSH_INTERVAL;
    const batchSize = Math.max(
        1,
        Math.min(options.batchSize ?? MAX_BATCH_EVENTS, MAX_BATCH_EVENTS),
    );
    const currentPath =
        options.path ??
        (() => (inBrowser ? window.location.pathname : undefined));
    const report = (error: Error) => {
        try {
            options.onError?.(error);
        } catch {
            // A failing error handler mustn't break the page either
        }
    };

    const queue: AnalyticsEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let destroyed = false;

    const cancelTimer = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
    };

    async function send(batch: AnalyticsEvent[], unloading: boolean) {
        const body = JSON.stringify({ events: batch } satisfies AnalyticsBatch);
        try {
            const accepted = await transport!(url, body, { unloading });
            if (!accepted)
                report(new Error(`Analytics: ${batch.length} events refused`));
        } catch (error) {
            report(toError(error));
        }
    }

    function flushQueue(unloading: boolean): Promise<void> {
        cancelTimer();
        const sends: Promise<void>[] = [];
        while (queue.length > 0)
            sends.push(send(queue.splice(0, batchSize), unloading));
        return Promise.all(sends).then(() => undefined);
    }

    const onHidden = () => {
        if (document.visibilityState === 'hidden') void flushQueue(true);
    };
    const onPageHide = () => void flushQueue(true);
    if (inBrowser) {
        document.addEventListener('visibilitychange', onHidden);
        window.addEventListener('pagehide', onPageHide);
    }

    return {
        enabled: true,
        track(name, details = {}) {
            if (destroyed) return;
            const event = normalizeEvent({
                ...details,
                name,
                path: normalizePath(details.path ?? currentPath()),
            });
            if (event === null) {
                report(new Error(`Analytics: invalid event "${name}" dropped`));
                return;
            }

            queue.push(event);
            if (queue.length >= batchSize) void flushQueue(false);
            else if (timer === undefined)
                timer = setTimeout(() => void flushQueue(false), flushInterval);
        },
        flush: () => flushQueue(false),
        destroy() {
            if (destroyed) return;
            destroyed = true;
            if (inBrowser) {
                document.removeEventListener('visibilitychange', onHidden);
                window.removeEventListener('pagehide', onPageHide);
            }
            void flushQueue(true);
        },
    };
}
