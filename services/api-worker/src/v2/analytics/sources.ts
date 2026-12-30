// region Imports
import {
    EVENT_NAME_PATTERN,
    MAX_LABEL_LENGTH,
} from '@sedaia/analytics/protocol';
import {
    type CloudflareAnalyticsCredentials,
    queryAnalyticsEngine,
    queryGraphql,
} from '~/lib/cloudflare-analytics.ts';
import { EVENT_COLUMNS, EVENTS_DATASET } from './dataset.ts';
import { addDays, type DayRange, isDay } from './days.ts';
import { ANALYTICS_SITES, productionHosts } from './sites.ts';
// endregion

/**
 * The three Cloudflare sources the hourly rollup reads, each answering rows ready for
 * `admin.analytics_*_daily`. Rows that wouldn't pass the tables' checks are dropped here, so
 * one odd value can't fail a whole day's rollup.
 */

/** The busiest paths kept per zone and day. Also named in `016_admin_panel.sql`. */
export const ANALYTICS_TOP_PATHS = 500;

/** The GraphQL API's limit on zones in one query. */
export const MAX_ZONES_PER_QUERY = 10;

const ZONE_ID_PATTERN = /^[0-9a-f]{32}$/;
const MAX_PAGE_PATH_LENGTH = 2048;

/** The start of `day` in UTC, as an ISO time. */
const startOf = (day: string) => `${day}T00:00:00Z`;

/** A count the API may send as a string or a number; `NaN` for anything else. */
function count(value: unknown): number {
    return typeof value === 'number' || typeof value === 'string'
        ? Number(value)
        : Number.NaN;
}

const isCount = (n: number) => Number.isSafeInteger(n) && n >= 0;

// region Events (Analytics Engine)
export interface EventDayRow {
    day: string;
    site: string;
    name: string;
    label: string;
    events: number;
    value: number;
}

/** The SQL that totals production events by day, site, name and label over `range`. */
export function eventsSql({ from, to }: DayRange): string {
    if (!isDay(from) || !isDay(to)) throw new RangeError('Invalid day range');
    const c = EVENT_COLUMNS;
    // `_sample_interval` is how many events a stored row stands for
    return `
        SELECT toStartOfDay(timestamp) AS day,
               ${c.site} AS site, ${c.name} AS name, ${c.label} AS label,
               SUM(_sample_interval) AS events,
               SUM(_sample_interval * ${c.value}) AS value
        FROM ${EVENTS_DATASET}
        WHERE timestamp >= toDateTime('${from} 00:00:00')
          AND timestamp < toDateTime('${addDays(to, 1)} 00:00:00')
          AND ${c.environment} = 'production'
        GROUP BY day, site, name, label
        ORDER BY day
        LIMIT 100000`;
}

const SITE_IDS = new Set(ANALYTICS_SITES.map((site) => site.id));

/** Analytics Engine rows as {@link EventDayRow}s, dropping any the table would refuse. */
export function parseEventRows(rows: Record<string, unknown>[]): EventDayRow[] {
    const parsed: EventDayRow[] = [];
    for (const row of rows) {
        const day = String(row.day ?? '').slice(0, 10);
        const site = String(row.site ?? '');
        const name = String(row.name ?? '');
        const label = String(row.label ?? '');
        const events = Math.round(count(row.events));
        const value = count(row.value);
        if (
            isDay(day) &&
            SITE_IDS.has(site) &&
            EVENT_NAME_PATTERN.test(name) &&
            label.length <= MAX_LABEL_LENGTH &&
            isCount(events) &&
            Number.isFinite(value)
        )
            parsed.push({ day, site, name, label, events, value });
    }
    return parsed;
}

export async function fetchEventDays(
    credentials: CloudflareAnalyticsCredentials,
    range: DayRange,
): Promise<EventDayRow[]> {
    const rows = await queryAnalyticsEngine<Record<string, unknown>>(
        credentials,
        eventsSql(range),
    );
    return parseEventRows(rows);
}
// endregion

// region Pages (zone HTTP analytics)
export interface HostDayRow {
    day: string;
    host: string;
    views: number;
    visits: number;
}

export interface PageDayRow extends HostDayRow {
    path: string;
}

/**
 * Visitors' successful HTML GETs: not bots' API calls or assets, and not Worker subrequests
 * (`requestSource: "eyeball"`).
 */
const PAGE_FILTER = `{
    datetime_geq: $start
    datetime_lt: $end
    requestSource: "eyeball"
    clientRequestHTTPHost_in: $hosts
    clientRequestHTTPMethodName: "GET"
    edgeResponseContentTypeName: "html"
    edgeResponseStatus_lt: 400
}`;

/** One day's traffic per host and to the busiest paths, for up to 10 zones. */
export const PAGES_QUERY = `query AnalyticsRollupPages(
    $zoneTags: [string!]
    $hosts: [string!]
    $start: Time!
    $end: Time!
    $limit: uint64!
) {
    viewer {
        zones(filter: { zoneTag_in: $zoneTags }) {
            hosts: httpRequestsAdaptiveGroups(limit: 100, filter: ${PAGE_FILTER}) {
                count
                sum { visits }
                dimensions { clientRequestHTTPHost }
            }
            paths: httpRequestsAdaptiveGroups(
                limit: $limit
                orderBy: [count_DESC]
                filter: ${PAGE_FILTER}
            ) {
                count
                sum { visits }
                dimensions { clientRequestHTTPHost clientRequestPath }
            }
        }
    }
}`;

interface TrafficGroup {
    count?: unknown;
    sum?: { visits?: unknown } | null;
    dimensions?: {
        clientRequestHTTPHost?: unknown;
        clientRequestPath?: unknown;
    } | null;
}

export interface PagesQueryData {
    viewer?: {
        zones?: { hosts?: TrafficGroup[]; paths?: TrafficGroup[] }[] | null;
    } | null;
}

/** The zone IDs in `ANALYTICS_ZONE_IDS`, dropping anything that isn't one. */
export function parseZoneIds(value: string | undefined): string[] {
    return (value ?? '')
        .split(',')
        .map((id) => id.trim().toLowerCase())
        .filter((id) => ZONE_ID_PATTERN.test(id));
}

/** One day's {@link PagesQueryData} as rows, adding up a host or path several zones report. */
export function parsePagesData(
    day: string,
    data: PagesQueryData,
): { hosts: HostDayRow[]; pages: PageDayRow[] } {
    const known = new Set(productionHosts());
    const hosts = new Map<string, HostDayRow>();
    const pages = new Map<string, PageDayRow>();

    const traffic = (group: TrafficGroup) => {
        const views = count(group.count);
        const visits = count(group.sum?.visits ?? 0);
        const host = group.dimensions?.clientRequestHTTPHost;
        return isCount(views) &&
            isCount(visits) &&
            typeof host === 'string' &&
            known.has(host)
            ? { host, views, visits }
            : null;
    };

    for (const zone of data.viewer?.zones ?? []) {
        for (const group of zone.hosts ?? []) {
            const row = traffic(group);
            if (row === null) continue;
            const total = hosts.get(row.host) ?? {
                day,
                ...row,
                views: 0,
                visits: 0,
            };
            total.views += row.views;
            total.visits += row.visits;
            hosts.set(row.host, total);
        }
        for (const group of zone.paths ?? []) {
            const row = traffic(group);
            const path = group.dimensions?.clientRequestPath;
            if (
                row === null ||
                typeof path !== 'string' ||
                path.length < 1 ||
                path.length > MAX_PAGE_PATH_LENGTH
            )
                continue;
            const key = `${row.host}\n${path}`;
            const total = pages.get(key) ?? {
                day,
                host: row.host,
                path,
                views: 0,
                visits: 0,
            };
            total.views += row.views;
            total.visits += row.visits;
            pages.set(key, total);
        }
    }
    return { hosts: [...hosts.values()], pages: [...pages.values()] };
}

/** One day's page traffic over `zoneIds` (at most {@link MAX_ZONES_PER_QUERY}). */
export async function fetchPageDay(
    credentials: CloudflareAnalyticsCredentials,
    zoneIds: string[],
    day: string,
): Promise<{ hosts: HostDayRow[]; pages: PageDayRow[] }> {
    if (zoneIds.length > MAX_ZONES_PER_QUERY)
        throw new RangeError(
            `At most ${MAX_ZONES_PER_QUERY} zones can be queried at once`,
        );
    const data = await queryGraphql<PagesQueryData>(credentials, PAGES_QUERY, {
        zoneTags: zoneIds,
        hosts: productionHosts(),
        start: startOf(day),
        end: startOf(addDays(day, 1)),
        limit: ANALYTICS_TOP_PATHS,
    });
    return parsePagesData(day, data);
}
// endregion

// region Storage (R2)
export interface StorageDayRow {
    day: string;
    bucket: string;
    payloadBytes: number;
    metadataBytes: number;
    objects: number;
}

/** Every R2 bucket's readings over a range of at most 31 days. */
export const STORAGE_QUERY = `query AnalyticsRollupStorage(
    $accountTag: string!
    $start: Time!
    $end: Time!
) {
    viewer {
        accounts(filter: { accountTag: $accountTag }) {
            r2StorageAdaptiveGroups(
                limit: 10000
                filter: { datetime_geq: $start, datetime_leq: $end }
                orderBy: [datetime_ASC]
            ) {
                max { objectCount payloadSize metadataSize }
                dimensions { bucketName datetime }
            }
        }
    }
}`;

export interface StorageQueryData {
    viewer?: {
        accounts?:
            | {
                  r2StorageAdaptiveGroups?: {
                      max?: {
                          objectCount?: unknown;
                          payloadSize?: unknown;
                          metadataSize?: unknown;
                      } | null;
                      dimensions?: {
                          bucketName?: unknown;
                          datetime?: unknown;
                      } | null;
                  }[];
              }[]
            | null;
    } | null;
}

/** Each bucket's last reading of each day in {@link StorageQueryData}. */
export function parseStorageData(data: StorageQueryData): StorageDayRow[] {
    const latest = new Map<string, { at: string; row: StorageDayRow }>();
    for (const account of data.viewer?.accounts ?? []) {
        for (const group of account.r2StorageAdaptiveGroups ?? []) {
            const bucket = group.dimensions?.bucketName;
            const at = group.dimensions?.datetime;
            if (typeof bucket !== 'string' || typeof at !== 'string') continue;
            const day = at.slice(0, 10);
            const row = {
                day,
                bucket,
                payloadBytes: count(group.max?.payloadSize),
                metadataBytes: count(group.max?.metadataSize ?? 0),
                objects: count(group.max?.objectCount),
            };
            if (
                !isDay(day) ||
                bucket.length < 1 ||
                bucket.length > 128 ||
                !isCount(row.payloadBytes) ||
                !isCount(row.metadataBytes) ||
                !isCount(row.objects)
            )
                continue;
            const key = `${bucket}\n${day}`;
            const seen = latest.get(key);
            if (seen === undefined || seen.at < at)
                latest.set(key, { at, row });
        }
    }
    return [...latest.values()].map(({ row }) => row);
}

export async function fetchStorageDays(
    credentials: CloudflareAnalyticsCredentials,
    { from, to }: DayRange,
): Promise<StorageDayRow[]> {
    const data = await queryGraphql<StorageQueryData>(
        credentials,
        STORAGE_QUERY,
        {
            accountTag: credentials.accountId,
            start: startOf(from),
            end: `${to}T23:59:59Z`,
        },
    );
    return parseStorageData(data);
}
// endregion
