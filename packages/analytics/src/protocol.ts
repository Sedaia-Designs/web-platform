/**
 * The wire format of `POST /v2/analytics/events`, shared by the client in this package and the
 * API (`services/api-worker/src/v2/analytics`), so both check the same limits.
 *
 * A request carries a batch of events. The API works out the site from the request's `Origin`
 * and the country from Cloudflare, and stores nothing else about the visitor: no IP address,
 * user agent, cookie or identifier.
 */

/** The API route, relative to the API's origin. */
export const EVENTS_PATH = '/v2/analytics/events';

/**
 * An event name: lowercase, starting with a letter, then letters, digits, `.`, `_` or `-`,
 * up to 48 characters. For example `download`, `release.download` or `contact-form.sent`.
 */
export const EVENT_NAME_PATTERN = /^[a-z][a-z0-9._-]{0,47}$/;

/** The most events one request may carry. */
export const MAX_BATCH_EVENTS = 20;

/** The longest `path`, in characters. */
export const MAX_PATH_LENGTH = 256;

/** The longest `label`, in characters. */
export const MAX_LABEL_LENGTH = 128;

/** The largest request body the API reads, in bytes. */
export const MAX_BODY_BYTES = 16 * 1024;

/** One event, as the client sends it. */
export interface AnalyticsEvent {
    /** What happened; see {@link EVENT_NAME_PATTERN}. */
    name: string;
    /** The page it happened on, without its query string or fragment, starting with `/`. */
    path?: string;
    /**
     * What it happened to, such as a project and version (`sacr@1.4.0`) or a button's purpose.
     * The admin panel's totals are broken down by name and label, so keep labels to a small,
     * fixed set: never put user input or identifiers in one.
     */
    label?: string;
    /** A number to add up across events, such as a duration or an amount. Defaults to 1. */
    value?: number;
}

/** The request body. */
export interface AnalyticsBatch {
    events: AnalyticsEvent[];
}

/**
 * Removes a path's query string and fragment and trims it to {@link MAX_PATH_LENGTH}.
 * Answers `undefined` for a value that isn't a path starting with `/`.
 */
export function normalizePath(path: string | undefined): string | undefined {
    if (path === undefined) return undefined;
    const bare = path.split(/[?#]/, 1)[0] ?? '';
    if (!bare.startsWith('/')) return undefined;
    return bare.slice(0, MAX_PATH_LENGTH);
}

/**
 * Checks an event against the protocol's limits, cleaning what can be cleaned: the path loses
 * its query string, the label is trimmed. Answers `null` when the event can't be sent, because
 * its name doesn't match {@link EVENT_NAME_PATTERN}, its label is too long, or its value isn't
 * a finite number.
 */
export function normalizeEvent(event: AnalyticsEvent): AnalyticsEvent | null {
    if (typeof event.name !== 'string' || !EVENT_NAME_PATTERN.test(event.name))
        return null;

    const normalized: AnalyticsEvent = { name: event.name };

    const path = normalizePath(event.path);
    if (path !== undefined) normalized.path = path;

    if (event.label !== undefined) {
        if (typeof event.label !== 'string') return null;
        const label = event.label.trim();
        if (label.length > MAX_LABEL_LENGTH) return null;
        if (label !== '') normalized.label = label;
    }

    if (event.value !== undefined) {
        if (typeof event.value !== 'number' || !Number.isFinite(event.value))
            return null;
        normalized.value = event.value;
    }

    return normalized;
}
