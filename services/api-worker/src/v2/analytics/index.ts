// region Imports
import {
    type AnalyticsEvent,
    MAX_BATCH_EVENTS,
    MAX_BODY_BYTES,
    normalizeEvent,
} from '@sedaia/analytics/protocol';
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import { allowOrigins } from '~/lib/cors.ts';
import { createRouter } from '~/lib/router.ts';
import { eventDataPoint } from './dataset.ts';
import { ANALYTICS_SITES, eventSource } from './sites.ts';
// endregion

/** Matches the `period` of `ANALYTICS_RATE_LIMIT` in wrangler.jsonc. */
const RATE_LIMIT_PERIOD_SECONDS = 60;

/**
 * Uncredentialed CORS for the sites in `ANALYTICS_SITES`. The client sends `text/plain`, which
 * needs no preflight, but the browser still needs `Access-Control-Allow-Origin` to let it read
 * the answer.
 */
const analyticsCors = allowOrigins({
    hosts: ANALYTICS_SITES.flatMap((site) => [
        ...site.hosts,
        ...site.previewHosts,
    ]),
    localPorts: ANALYTICS_SITES.flatMap((site) => site.localPorts),
    allowMethods: ['POST', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
});

/**
 * The shape of a batch. The limits on each field are checked afterwards by `normalizeEvent`,
 * which the client runs too.
 */
const batchSchema = z.object({
    events: z
        .array(
            z.object({
                name: z.string(),
                path: z.string().optional(),
                label: z.string().optional(),
                value: z.number().optional(),
            }),
        )
        .min(1)
        .max(MAX_BATCH_EVENTS),
});

function refuse(error: string) {
    return { error } satisfies ErrorResponse;
}

/**
 * `/v2/analytics`, the routes the sites call through `@sedaia/analytics`.
 *
 * - `POST /events`: an {@link AnalyticsBatch} of up to `MAX_BATCH_EVENTS` events, sent as JSON
 *   with a `text/plain` or `application/json` content type, from one of `ANALYTICS_SITES`'
 *   origins. Each event becomes one data point in the `ANALYTICS_EVENTS` dataset, laid out as
 *   `EVENT_COLUMNS`. Answers 204, or 403 for another origin, 413 for a body over
 *   `MAX_BODY_BYTES`, 400 when any event breaks the protocol's limits (none is stored) and 429
 *   past `ANALYTICS_RATE_LIMIT`.
 *
 * Only the site, environment, country and the event itself are stored: never the visitor's IP
 * address, user agent or cookies. The IP is only used, unstored, as the rate limit's key.
 */
export const analytics = createRouter();

analytics.use('/events', analyticsCors);

analytics.post('/events', async (c) => {
    // region Origin and rate limit
    const source = eventSource(c.req.header('Origin'));
    if (source === null) return c.json(refuse('Origin not allowed'), 403);

    const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
    const { success } = await c.env.ANALYTICS_RATE_LIMIT.limit({
        key: `analytics:${ip}`,
    });
    if (!success) {
        c.header('Retry-After', String(RATE_LIMIT_PERIOD_SECONDS));
        return c.json(refuse('Too many requests, try again later'), 429);
    }
    // endregion

    // region Body
    const declared = Number(c.req.header('Content-Length') ?? 0);
    if (declared > MAX_BODY_BYTES)
        return c.json(refuse('Request body too large'), 413);
    const text = await c.req.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES)
        return c.json(refuse('Request body too large'), 413);

    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        return c.json(refuse('The body must be JSON'), 400);
    }
    const parsed = batchSchema.safeParse(json);
    if (!parsed.success)
        return c.json(
            refuse(`Send { events } with 1 to ${MAX_BATCH_EVENTS} events`),
            400,
        );

    const events: AnalyticsEvent[] = [];
    for (const [index, event] of parsed.data.events.entries()) {
        const normalized = normalizeEvent(event);
        if (normalized === null)
            return c.json(refuse(`Event ${index} is invalid`), 400);
        events.push(normalized);
    }
    // endregion

    // region Store
    const country = (c.req.raw.cf?.country as string | undefined) ?? '';
    for (const event of events)
        c.env.ANALYTICS_EVENTS.writeDataPoint(
            eventDataPoint(source, event, country),
        );
    return c.body(null, 204);
    // endregion
});
