// region Imports
import { EVENT_NAME_PATTERN } from '@sedaia/analytics/protocol';
import type {
    AnalyticsEventsResponse,
    AnalyticsPagesResponse,
    AnalyticsSite,
    AnalyticsStorageResponse,
    ErrorResponse,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import { createRouter } from '~/lib/router.ts';
import {
    addDays,
    type DayRange,
    daySpan,
    isDay,
    toDay,
} from '~/v2/analytics/days.ts';
import { ANALYTICS_SITES } from '~/v2/analytics/sites.ts';
import { requireSession, useAdminDatabase } from '~/v2/admin/lib';
import { parse } from '../releases/request';
import { readEvents, readPages, readStorage } from './sql.ts';
// endregion

/** The range a request without `from` and `to` gets, in days, today included. */
export const DEFAULT_RANGE_DAYS = 30;
/** The longest range one request may ask for, in days. */
export const MAX_RANGE_DAYS = 366;

const day = z.string().refine(isDay, 'must be a YYYY-MM-DD date');
const rangeQuery = z.object({ from: day.optional(), to: day.optional() });

const siteId = z.enum(
    ANALYTICS_SITES.map((site) => site.id) as [string, ...string[]],
);

const eventsQuery = rangeQuery.extend({
    site: siteId.optional(),
    name: z.string().regex(EVENT_NAME_PATTERN).optional(),
});
const pagesQuery = rangeQuery
    .extend({
        site: siteId.optional(),
        host: z.string().min(1).max(253).optional(),
    })
    .refine(
        (query) => !(query.site && query.host),
        'Send site or host, not both',
    );
const storageQuery = rangeQuery.extend({
    bucket: z.string().min(1).max(128).optional(),
});

/**
 * The range a query asks for: `to` defaults to today (UTC) and `from` to
 * {@link DEFAULT_RANGE_DAYS} days before it. Answers a message for a range that runs backwards
 * or is longer than {@link MAX_RANGE_DAYS}.
 */
export function resolveRange(
    { from, to }: { from?: string; to?: string },
    now = new Date(),
): { ok: true; range: DayRange } | { ok: false; message: string } {
    const end = to ?? toDay(now);
    const start = from ?? addDays(end, -(DEFAULT_RANGE_DAYS - 1));
    if (start > end) return { ok: false, message: 'from must not be after to' };
    if (daySpan(start, end) > MAX_RANGE_DAYS)
        return {
            ok: false,
            message: `A range can cover at most ${MAX_RANGE_DAYS} days`,
        };
    return { ok: true, range: { from: start, to: end } };
}

/**
 * Analytics under `/v2/admin/analytics`, for every signed-in account. Everything is read from
 * the daily rollups the hourly cron makes (`src/v2/analytics/rollup.ts`), never from Cloudflare
 * during a request. Every route but `/sites` takes `from` and `to` (UTC `YYYY-MM-DD`, both
 * included; see {@link resolveRange}) and answers 400 for a bad query. Reads aren't audited.
 *
 * - `GET /sites`: the sites events come from, and their hosts, as {@link AnalyticsSite}s.
 * - `GET /events?site&name`: {@link AnalyticsEventsResponse}, the events sent through
 *   `@sedaia/analytics`.
 * - `GET /pages?site|host`: {@link AnalyticsPagesResponse}, page traffic from the zones'
 *   analytics, for a site's production hosts or one host.
 * - `GET /storage?bucket`: {@link AnalyticsStorageResponse}, R2 bucket sizes.
 */
export const analytics = createRouter();

analytics.use('*', requireSession());

analytics.get('/sites', (c) =>
    c.json<AnalyticsSite[]>(
        ANALYTICS_SITES.map((site) => ({
            id: site.id,
            hosts: [...site.hosts],
        })),
    ),
);

analytics.get('/events', async (c) => {
    const query = parse(eventsQuery, c.req.query());
    if (!query.ok) return c.json<ErrorResponse>({ error: query.message }, 400);
    const resolved = resolveRange(query.data);
    if (!resolved.ok)
        return c.json<ErrorResponse>({ error: resolved.message }, 400);

    const db = await useAdminDatabase(c);
    const result = await readEvents(db, {
        ...resolved.range,
        site: query.data.site,
        name: query.data.name,
    });
    return c.json<AnalyticsEventsResponse>({ ...resolved.range, ...result });
});

analytics.get('/pages', async (c) => {
    const query = parse(pagesQuery, c.req.query());
    if (!query.ok) return c.json<ErrorResponse>({ error: query.message }, 400);
    const resolved = resolveRange(query.data);
    if (!resolved.ok)
        return c.json<ErrorResponse>({ error: resolved.message }, 400);

    const db = await useAdminDatabase(c);
    const result = await readPages(db, {
        ...resolved.range,
        hosts: query.data.host
            ? [query.data.host]
            : query.data.site
              ? [
                    ...ANALYTICS_SITES.find(
                        (site) => site.id === query.data.site,
                    )!.hosts,
                ]
              : undefined,
    });
    return c.json<AnalyticsPagesResponse>({ ...resolved.range, ...result });
});

analytics.get('/storage', async (c) => {
    const query = parse(storageQuery, c.req.query());
    if (!query.ok) return c.json<ErrorResponse>({ error: query.message }, 400);
    const resolved = resolveRange(query.data);
    if (!resolved.ok)
        return c.json<ErrorResponse>({ error: resolved.message }, 400);

    const db = await useAdminDatabase(c);
    const result = await readStorage(db, {
        ...resolved.range,
        bucket: query.data.bucket,
    });
    return c.json<AnalyticsStorageResponse>({ ...resolved.range, ...result });
});
