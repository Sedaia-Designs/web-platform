/**
 * The `/v2/admin/analytics` responses: daily totals the API's hourly cron rolls up from
 * Cloudflare. Days are UTC `YYYY-MM-DD` dates. A range runs from `from` to `to`, both included;
 * today's figures keep growing until the day is over.
 */

/** Fields every analytics response has. */
export interface AnalyticsRange {
    from: string;
    to: string;
    /** ISO time of the newest rollup in the range, or `null` when there is no data yet. */
    updatedAt: string | null;
}

/** One site the API takes events from: the body of `GET /v2/admin/analytics/sites` is a list. */
export interface AnalyticsSite {
    id: string;
    /** Its production hosts; page figures are by host. */
    hosts: string[];
}

/** A day of events sent through `@sedaia/analytics`. */
export interface AnalyticsEventDay {
    day: string;
    events: number;
    /** The events' values added up; an event sent without one counts 1. */
    value: number;
}

/** The range's events for one site, name and label (`''` for none). */
export interface AnalyticsEventTotal {
    site: string;
    name: string;
    label: string;
    events: number;
    value: number;
}

/** `GET /v2/admin/analytics/events`. */
export interface AnalyticsEventsResponse extends AnalyticsRange {
    /** Every day of the range, oldest first, with zeros where nothing happened. */
    daily: AnalyticsEventDay[];
    /** Most events first, up to 200. */
    totals: AnalyticsEventTotal[];
}

/** Visitors' HTML page requests: `views` counts them; `visits` the ones that began a visit. */
export interface AnalyticsTraffic {
    views: number;
    visits: number;
}

/** A day of page traffic. */
export interface AnalyticsPageDay extends AnalyticsTraffic {
    day: string;
}

/** The range's traffic to one path. */
export interface AnalyticsPageTotal extends AnalyticsTraffic {
    host: string;
    path: string;
}

/** `GET /v2/admin/analytics/pages`. */
export interface AnalyticsPagesResponse extends AnalyticsRange {
    /** Every day of the range, oldest first, over every page of the hosts asked for. */
    daily: AnalyticsPageDay[];
    /**
     * Most views first, up to 50. Only each day's busiest paths are kept, so a quiet path's
     * figures can be low or missing.
     */
    topPaths: AnalyticsPageTotal[];
}

/** One R2 bucket's size on one day, at that day's last reading. */
export interface AnalyticsStorageDay {
    day: string;
    bucket: string;
    payloadBytes: number;
    metadataBytes: number;
    objects: number;
}

/** `GET /v2/admin/analytics/storage`. */
export interface AnalyticsStorageResponse extends AnalyticsRange {
    /** Oldest first, then by bucket; days without a reading are left out. */
    daily: AnalyticsStorageDay[];
    /** Each bucket's last reading in the range. */
    latest: AnalyticsStorageDay[];
}
