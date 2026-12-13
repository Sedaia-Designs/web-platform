import type { PurgeEnv } from '~/lib/cache-purge.ts';
import { connect } from '~/lib/database/client.ts';
import { cleanUpReleases } from './releases/cleanup.ts';
import { syncDueListings } from './releases/listings/cron.ts';
import { cleanUpRenders } from './renders/cleanup.ts';

/**
 * The hourly cron trigger's work (`wrangler.jsonc`): the render and release purges, then the
 * marketplace listing sync, last so slow platforms can't hold up the purges. It opens its own
 * admin database client, since a scheduled run has no request. A step that throws is logged
 * and doesn't stop the others.
 */
export async function cleanUp(env: Env & PurgeEnv): Promise<void> {
    const db = await connect(env.HYPERDRIVE_ADMIN.connectionString);
    try {
        const cleanups = [
            ['renders', cleanUpRenders],
            ['releases', cleanUpReleases],
            ['listing sync', syncDueListings],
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
