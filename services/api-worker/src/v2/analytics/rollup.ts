import type { Client } from 'pg';
import {
    analyticsCredentials,
    type CloudflareAnalyticsEnv,
} from '~/lib/cloudflare-analytics.ts';
import { eachDay, type RollupLimits, rollupRange, toDay } from './days.ts';
import {
    fetchEventDays,
    fetchPageDay,
    fetchStorageDays,
    MAX_ZONES_PER_QUERY,
    parseZoneIds,
} from './sources.ts';
import {
    lastRolledDay,
    replaceEventDays,
    replacePageDay,
    upsertStorageDays,
} from './sql.ts';

/** What the rollup reads from the Worker's bindings. */
export interface AnalyticsRollupEnv extends CloudflareAnalyticsEnv {
    /** Comma-separated zone IDs; see `wrangler.jsonc`. */
    ANALYTICS_ZONE_IDS?: string;
}

/**
 * How far back each source reaches and how much one run takes on. Analytics Engine keeps three
 * months and answers a range in one query. Zone traffic is kept at least 31 days and queried a
 * day at a time, so a gap is filled a week per run. R2 storage takes at most 31 days a query.
 */
export const ROLLUP_LIMITS = {
    events: { retentionDays: 90, maxDaysPerRun: 90 },
    pages: { retentionDays: 30, maxDaysPerRun: 7 },
    storage: { retentionDays: 30, maxDaysPerRun: 30 },
} as const satisfies Record<string, RollupLimits>;

export type RollupSource = keyof typeof ROLLUP_LIMITS;

export type RollupOutcome =
    | { status: 'done'; from: string; to: string; rows: number }
    | { status: 'skipped'; reason: string }
    | { status: 'failed'; error: string };

/**
 * The analytics step of the hourly cron trigger: rolls Cloudflare's events, page traffic and R2
 * storage up into the `admin.analytics_*_daily` tables (see `ROLLUP_LIMITS` for which days).
 * Each source is rolled up on its own, so one that fails is logged and doesn't stop the others.
 * Everything is skipped while `CF_ANALYTICS_TOKEN` or `R2_ACCOUNT_ID` is unset, as in local dev.
 */
export async function rollUpAnalytics(
    db: Client,
    env: AnalyticsRollupEnv,
    now = new Date(),
): Promise<Record<RollupSource, RollupOutcome>> {
    const credentials = analyticsCredentials(env);
    if (credentials === null) {
        const skipped = {
            status: 'skipped',
            reason: 'CF_ANALYTICS_TOKEN or R2_ACCOUNT_ID is unset',
        } as const;
        console.warn(`Analytics not rolled up: ${skipped.reason}`);
        return { events: skipped, pages: skipped, storage: skipped };
    }
    const today = toDay(now);

    const run = async (
        source: RollupSource,
        work: () => Promise<RollupOutcome>,
    ): Promise<RollupOutcome> => {
        try {
            return await work();
        } catch (error) {
            console.error(`The ${source} analytics rollup failed`, error);
            return {
                status: 'failed',
                error: error instanceof Error ? error.message : String(error),
            };
        }
    };

    const events = await run('events', async () => {
        const range = rollupRange(
            await lastRolledDay(db, 'analytics_events_daily'),
            today,
            ROLLUP_LIMITS.events,
        );
        const rows = await fetchEventDays(credentials, range);
        await replaceEventDays(db, range, rows);
        return { status: 'done', ...range, rows: rows.length };
    });

    const pages = await run('pages', async () => {
        const zoneIds = parseZoneIds(env.ANALYTICS_ZONE_IDS);
        if (zoneIds.length === 0)
            return { status: 'skipped', reason: 'ANALYTICS_ZONE_IDS is empty' };
        const range = rollupRange(
            await lastRolledDay(db, 'analytics_hosts_daily'),
            today,
            ROLLUP_LIMITS.pages,
        );
        if (zoneIds.length > MAX_ZONES_PER_QUERY)
            console.warn(
                `Only the first ${MAX_ZONES_PER_QUERY} of ANALYTICS_ZONE_IDS are rolled up`,
            );
        let rows = 0;
        for (const day of eachDay(range.from, range.to)) {
            const traffic = await fetchPageDay(
                credentials,
                zoneIds.slice(0, MAX_ZONES_PER_QUERY),
                day,
            );
            await replacePageDay(db, day, traffic);
            rows += traffic.hosts.length + traffic.pages.length;
        }
        return { status: 'done', ...range, rows };
    });

    const storage = await run('storage', async () => {
        const range = rollupRange(
            await lastRolledDay(db, 'analytics_storage_daily'),
            today,
            ROLLUP_LIMITS.storage,
        );
        const rows = await fetchStorageDays(credentials, range);
        await upsertStorageDays(db, rows);
        return { status: 'done', ...range, rows: rows.length };
    });

    return { events, pages, storage };
}
