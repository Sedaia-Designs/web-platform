import type {
    AnalyticsEventDay,
    AnalyticsEventTotal,
    AnalyticsPageDay,
    AnalyticsPageTotal,
    AnalyticsStorageDay,
} from '@sedaia/types/api/v2/responses';
import type { Client } from 'pg';
import type { DayRange } from '~/v2/analytics/days.ts';

/** Most rows a breakdown answers. */
export const EVENT_TOTALS_LIMIT = 200;
export const TOP_PATHS_LIMIT = 50;

/**
 * Reads of the `admin.analytics_*_daily` rollups. Days come back as `YYYY-MM-DD` text, so the
 * pg driver never turns them into local-time dates; sums as `float8`, which JavaScript reads as
 * numbers, rather than `numeric` strings. Each read also answers its rows' newest `updated_at`.
 */

const iso = (value: Date | null) => value?.toISOString() ?? null;

export interface EventFilter extends DayRange {
    site?: string;
    name?: string;
}

export async function readEvents(
    db: Client,
    { from, to, site, name }: EventFilter,
): Promise<{
    daily: AnalyticsEventDay[];
    totals: AnalyticsEventTotal[];
    updatedAt: string | null;
}> {
    const where = `day BETWEEN $1 AND $2
                   AND ($3::text IS NULL OR site = $3)
                   AND ($4::text IS NULL OR name = $4)`;
    const values = [from, to, site ?? null, name ?? null];

    // Every day of the range, with zeros where there are no rows
    const daily = await db.query<
        AnalyticsEventDay & { updated_at: Date | null }
    >({
        text: `SELECT d.day::date::text AS day,
                      coalesce(sum(e.events), 0)::float8 AS events,
                      coalesce(sum(e.value), 0)::float8 AS value,
                      max(e.updated_at) AS updated_at
               FROM generate_series($1::date, $2::date, interval '1 day') AS d (day)
               LEFT JOIN admin.analytics_events_daily e
                   ON e.day = d.day::date
                   AND ($3::text IS NULL OR e.site = $3)
                   AND ($4::text IS NULL OR e.name = $4)
               GROUP BY d.day
               ORDER BY d.day`,
        values,
    });
    const totals = await db.query<AnalyticsEventTotal>({
        text: `SELECT site, name, label,
                      sum(events)::float8 AS events, sum(value)::float8 AS value
               FROM admin.analytics_events_daily
               WHERE ${where}
               GROUP BY site, name, label
               ORDER BY sum(events) DESC, site, name, label
               LIMIT ${EVENT_TOTALS_LIMIT}`,
        values,
    });

    let updatedAt: Date | null = null;
    for (const row of daily.rows)
        if (row.updated_at && (!updatedAt || row.updated_at > updatedAt))
            updatedAt = row.updated_at;
    return {
        daily: daily.rows.map(({ day, events, value }) => ({
            day,
            events,
            value,
        })),
        totals: totals.rows,
        updatedAt: iso(updatedAt),
    };
}

export interface PageFilter extends DayRange {
    /** Only these hosts; every host when left out. */
    hosts?: string[];
}

export async function readPages(
    db: Client,
    { from, to, hosts }: PageFilter,
): Promise<{
    daily: AnalyticsPageDay[];
    topPaths: AnalyticsPageTotal[];
    updatedAt: string | null;
}> {
    const values = [from, to, hosts ?? null];
    const daily = await db.query<AnalyticsPageDay>({
        text: `SELECT d.day::date::text AS day,
                      coalesce(sum(h.views), 0)::float8 AS views,
                      coalesce(sum(h.visits), 0)::float8 AS visits
               FROM generate_series($1::date, $2::date, interval '1 day') AS d (day)
               LEFT JOIN admin.analytics_hosts_daily h
                   ON h.day = d.day::date AND ($3::text[] IS NULL OR h.host = ANY ($3))
               GROUP BY d.day
               ORDER BY d.day`,
        values,
    });
    const topPaths = await db.query<AnalyticsPageTotal>({
        text: `SELECT host, path, sum(views)::float8 AS views, sum(visits)::float8 AS visits
               FROM admin.analytics_pages_daily
               WHERE day BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR host = ANY ($3))
               GROUP BY host, path
               ORDER BY sum(views) DESC, host, path
               LIMIT ${TOP_PATHS_LIMIT}`,
        values,
    });
    const updated = await db.query<{ updated_at: Date | null }>({
        text: `SELECT max(updated_at) AS updated_at FROM admin.analytics_hosts_daily
               WHERE day BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR host = ANY ($3))`,
        values,
    });
    return {
        daily: daily.rows,
        topPaths: topPaths.rows,
        updatedAt: iso(updated.rows[0]?.updated_at ?? null),
    };
}

export interface StorageFilter extends DayRange {
    bucket?: string;
}

export async function readStorage(
    db: Client,
    { from, to, bucket }: StorageFilter,
): Promise<{
    daily: AnalyticsStorageDay[];
    latest: AnalyticsStorageDay[];
    updatedAt: string | null;
}> {
    const { rows } = await db.query<AnalyticsStorageDay & { updated_at: Date }>(
        {
            text: `SELECT day::text AS day, bucket,
                      payload_bytes::float8 AS "payloadBytes",
                      metadata_bytes::float8 AS "metadataBytes",
                      objects::float8 AS objects,
                      updated_at
               FROM admin.analytics_storage_daily
               WHERE day BETWEEN $1 AND $2 AND ($3::text IS NULL OR bucket = $3)
               ORDER BY day, bucket`,
            values: [from, to, bucket ?? null],
        },
    );

    const latest = new Map<string, AnalyticsStorageDay>();
    let updatedAt: Date | null = null;
    const daily = rows.map(({ updated_at, ...row }) => {
        // Rows are oldest first, so the last one seen per bucket is its latest
        latest.set(row.bucket, row);
        if (!updatedAt || updated_at > updatedAt) updatedAt = updated_at;
        return row;
    });
    return { daily, latest: [...latest.values()], updatedAt: iso(updatedAt) };
}
