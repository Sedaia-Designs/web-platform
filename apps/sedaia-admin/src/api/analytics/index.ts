import { query } from '@solidjs/router';
import { ApiError, errorMessage, fetchJson } from '@sedaia/api';
import type {
    AnalyticsEventsResponse,
    AnalyticsPagesResponse,
    AnalyticsSite,
    AnalyticsStorageResponse,
} from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { guardSession } from '../session';

// Calls to /v2/admin/analytics, for every signed-in account. Everything is read from the daily
// rollups the API's hourly cron makes, so nothing here reaches Cloudflare. Show failures with
// `analyticsErrorMessage`.

/** Days from `from` to `to`, both included, as UTC `YYYY-MM-DD` dates. */
export interface AnalyticsRange {
    from: string;
    to: string;
}

/** `adminRoute('/analytics<path>')` with `params`, leaving out the unset ones. */
function analyticsUrl(
    path: string,
    params: Record<string, string | undefined>,
): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) search.set(key, value);
    }
    return adminRoute(`/analytics${path}?${search}`);
}

function load<T>(url: string, context: string): Promise<T> {
    return guardSession(fetchJson<T>(url, context, { cache: 'no-store' }));
}

/** GET /v2/admin/analytics/sites — the sites events come from, with their hosts. */
export const listAnalyticsSites = query(
    (): Promise<AnalyticsSite[]> =>
        load(adminRoute('/analytics/sites'), 'Could not load the sites'),
    'listAnalyticsSites',
);

/**
 * GET /v2/admin/analytics/events — events sent through `@sedaia/analytics`, every day of the
 * range and the largest totals. Cached per range and filters.
 *
 * @throws {ApiError} 400 for a bad range, site or name.
 */
export const getAnalyticsEvents = query(
    (
        range: AnalyticsRange,
        filters: { site?: string; name?: string } = {},
    ): Promise<AnalyticsEventsResponse> =>
        load(
            analyticsUrl('/events', { ...range, ...filters }),
            'Could not load the events',
        ),
    'getAnalyticsEvents',
);

/**
 * GET /v2/admin/analytics/pages — page traffic, every day of the range and the busiest paths,
 * for one site's hosts or all of them. Cached per range and site.
 *
 * @throws {ApiError} 400 for a bad range or site.
 */
export const getAnalyticsPages = query(
    (
        range: AnalyticsRange,
        filters: { site?: string } = {},
    ): Promise<AnalyticsPagesResponse> =>
        load(
            analyticsUrl('/pages', { ...range, ...filters }),
            'Could not load the page traffic',
        ),
    'getAnalyticsPages',
);

/**
 * GET /v2/admin/analytics/storage — every bucket's size per day, and its latest. Cached per
 * range.
 *
 * @throws {ApiError} 400 for a bad range.
 */
export const getAnalyticsStorage = query(
    (range: AnalyticsRange): Promise<AnalyticsStorageResponse> =>
        load(analyticsUrl('/storage', { ...range }), 'Could not load storage'),
    'getAnalyticsStorage',
);

/** The message to show for a failed analytics call: the API's `{ error }` when it sent one. */
export function analyticsErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
        const body = error.body as { error?: unknown } | undefined;
        if (typeof body?.error === 'string') {
            return body.error.endsWith('.') ? body.error : `${body.error}.`;
        }
    }
    return errorMessage(error);
}
