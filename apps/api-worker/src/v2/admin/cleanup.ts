import type { PurgeEnv } from '~/lib/cache-purge.ts';
import { connect } from '~/lib/database/client.ts';
import { cleanUpReleases } from './releases/cleanup.ts';
import { cleanUpRenders } from './renders/cleanup.ts';

/**
 * The hourly cron trigger's cleanup (`wrangler.jsonc`): renders, then releases. It opens its own
 * admin database client, since a scheduled run has no request. A cleanup that throws is logged
 * and doesn't stop the other.
 */
export async function cleanUp(env: Env & PurgeEnv): Promise<void> {
    const db = await connect(env.HYPERDRIVE_ADMIN.connectionString);
    try {
        const cleanups = [
            ['renders', cleanUpRenders],
            ['releases', cleanUpReleases],
        ] as const;
        for (const [name, cleanup] of cleanups) {
            try {
                await cleanup(db, env);
            } catch (error) {
                console.error(`The ${name} cleanup failed`, error);
            }
        }
    } finally {
        await db.end();
    }
}
