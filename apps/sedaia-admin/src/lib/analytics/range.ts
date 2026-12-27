// The analytics page's date range and site filter, kept in the URL (`?range=90&site=docs`) so a
// view can be linked. Days are UTC, like the API's rollups.

import type { AnalyticsRange } from '~/api';

/** The ranges the page offers, in days, today included. */
export const RANGE_PRESETS = [7, 30, 90, 365] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

/** The range a page opens on, and the home page's. */
export const DEFAULT_RANGE: RangePreset = 30;

const SITE_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** Today's UTC date, `YYYY-MM-DD`. */
export function utcToday(now = new Date()): string {
    return now.toISOString().slice(0, 10);
}

/** `day` moved by `days`, which may be negative. */
export function addDays(day: string, days: number): string {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

/** Every day from `from` to `to`, both included. */
export function eachDay({ from, to }: AnalyticsRange): string[] {
    const days: string[] = [];
    for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
    return days;
}

/** The last `days` days, ending today. */
export function presetRange(
    days: RangePreset,
    now = new Date(),
): AnalyticsRange {
    const to = utcToday(now);
    return { from: addDays(to, -(days - 1)), to };
}

export interface AnalyticsSearch {
    range: RangePreset;
    /** A site id from `/v2/admin/analytics/sites`, or every site when unset. */
    site?: string;
}

type SearchParams = Partial<Record<string, string | string[]>>;

const first = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value[0] : value;

/** The filters in the URL, ignoring values the page doesn't offer. */
export function parseAnalyticsSearch(params: SearchParams): AnalyticsSearch {
    const range = Number(first(params.range));
    const site = first(params.site);
    return {
        range: (RANGE_PRESETS as readonly number[]).includes(range)
            ? (range as RangePreset)
            : DEFAULT_RANGE,
        site: site && SITE_ID.test(site) ? site : undefined,
    };
}

/** The URL values for `search`, leaving the defaults out so the plain URL stays the default. */
export function analyticsSearchParams(
    search: AnalyticsSearch,
): Record<string, string | undefined> {
    return {
        range:
            search.range === DEFAULT_RANGE ? undefined : String(search.range),
        site: search.site,
    };
}
