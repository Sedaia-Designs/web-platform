import type { Client } from 'pg';
import type { PurgeEnv } from '~/lib/cache-purge.ts';
import { connect } from '~/lib/database/client.ts';
import {
    type AnalyticsRollupEnv,
    rollUpAnalytics,
} from '~/v2/analytics/rollup.ts';
import { AUDIT_PRUNE_BATCH_SIZE } from './constants.ts';
import { pruneAuditLog } from './audit/sql.ts';
import { deleteExpiredEmailChanges, deleteStaleSessions } from './lib/sql.ts';
import { cleanUpReleases } from './releases/cleanup.ts';
import { syncDueListings } from './releases/listings/cron.ts';
import { cleanUpRenders } from './renders/cleanup.ts';

/**
 * The hourly cron trigger's work (`wrangler.jsonc`): the render and release purges, removing
 * sessions that ended over `STALE_SESSION_RETENTION_MINUTES` ago, expired email changes and
 * audit entries over a year old (`AUDIT_PRUNE_BATCH_SIZE` a run), then the marketplace listing
 * sync and the analytics rollup, last so slow platforms and Cloudflare's APIs can't hold up the
 * others. It opens its own admin database
 * client, since a scheduled run has no request. A step that throws is logged and doesn't stop
 * the others.
 */
export async function cleanUp(
    env: Env & PurgeEnv & AnalyticsRollupEnv,
): Promise<void> {
    const db = await connect(env.HYPERDRIVE_ADMIN.connectionString);
    try {
        const cleanups = [
            ['renders', cleanUpRenders],
            ['releases', cleanUpReleases],
            ['stale sessions', (db: Client) => deleteStaleSessions(db)],
            [
                'expired email changes',
                (db: Client) => deleteExpiredEmailChanges(db),
            ],
            [
                'audit retention',
                (db: Client) => pruneAuditLog(db, AUDIT_PRUNE_BATCH_SIZE),
            ],
            ['listing sync', syncDueListings],
            [
                'analytics rollup',
                (db: Client, env: AnalyticsRollupEnv) =>
                    rollUpAnalytics(db, env),
            ],
        ] as const;
        for (const [name, cleanup] of cleanups) {
            try {
                await cleanup(db, env);
            } catch (error) {
                console.error(`The ${name} step failed`, error);
            }
        }
    } finally {
        await db.end();
    }
}
