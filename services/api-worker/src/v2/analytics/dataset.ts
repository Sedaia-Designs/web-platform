import type { AnalyticsEvent } from '@sedaia/analytics/protocol';
import type { EventSource } from './sites.ts';

/**
 * The Workers Analytics Engine dataset behind the `ANALYTICS_EVENTS` binding (`wrangler.jsonc`),
 * and the table its SQL API queries.
 */
export const EVENTS_DATASET = 'sedaia_events';

/**
 * Where each field of an event is stored. Analytics Engine columns are positional (`blob1` to
 * `blob20`, `double1` to `double20`), so never reorder these: add new fields at the end.
 * `index1` is the site, which Analytics Engine samples by.
 */
export const EVENT_COLUMNS = {
    site: 'blob1',
    environment: 'blob2',
    name: 'blob3',
    path: 'blob4',
    label: 'blob5',
    /** The visitor's two-letter country from Cloudflare, or `''` when unknown. */
    country: 'blob6',
    value: 'double1',
} as const;

/** One event as the data point `writeDataPoint` stores, laid out as {@link EVENT_COLUMNS}. */
export function eventDataPoint(
    source: EventSource,
    event: AnalyticsEvent,
    country: string,
): AnalyticsEngineDataPoint {
    return {
        indexes: [source.site],
        blobs: [
            source.site,
            source.environment,
            event.name,
            event.path ?? '',
            event.label ?? '',
            country,
        ],
        doubles: [event.value ?? 1],
    };
}
