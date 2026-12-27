// Totals and series the analytics page and the home page draw from the API's responses.

import type {
    AnalyticsEventsResponse,
    AnalyticsPagesResponse,
    AnalyticsStorageDay,
    AnalyticsStorageResponse,
} from '@sedaia/types/api/v2/responses';
import type { AnalyticsRange } from '~/api';
import { eachDay } from './range';

/**
 * The event name the sites send for a release download, which the home page's Downloads figure
 * counts. Use it when wiring `@sedaia/analytics` into a download button, with the project and
 * version as the label (`sacr@1.4.0`).
 */
export const DOWNLOAD_EVENT = 'release.download';

const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);

/** A bucket's size: its objects plus their metadata. */
export const storedBytes = (row: AnalyticsStorageDay) =>
    row.payloadBytes + row.metadataBytes;

export function pageTotals(pages: AnalyticsPagesResponse) {
    return {
        views: sum(pages.daily.map((day) => day.views)),
        visits: sum(pages.daily.map((day) => day.visits)),
    };
}

export function eventTotal(events: AnalyticsEventsResponse): number {
    return sum(events.daily.map((day) => day.events));
}

/** Every bucket's latest reading added up, and how many objects they hold. */
export function storageTotal(storage: AnalyticsStorageResponse) {
    return {
        bytes: sum(storage.latest.map(storedBytes)),
        objects: sum(storage.latest.map((row) => row.objects)),
    };
}

/**
 * Every bucket's size added up per day of `range`, `null` on days without a reading. A bucket
 * missing from a day keeps its last reading before it, so one late figure doesn't dip the line.
 */
export function storageSeries(
    storage: AnalyticsStorageResponse,
    range: AnalyticsRange,
): (number | null)[] {
    const byDay = Map.groupBy(storage.daily, (row) => row.day);
    const last = new Map<string, number>();
    return eachDay(range).map((day) => {
        const rows = byDay.get(day);
        if (rows === undefined) return null;
        for (const row of rows) last.set(row.bucket, storedBytes(row));
        return sum([...last.values()]);
    });
}
