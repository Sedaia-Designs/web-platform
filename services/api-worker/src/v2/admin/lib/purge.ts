import type { Client } from 'pg';
import { purgeCache, type PurgeEnv } from '~/lib/cache-purge.ts';
import { Audit } from './audit.ts';

/**
 * What the cron trigger's cleanups share: removing rows whose `delete_after` has passed, one at a
 * time, with failing ones marked so they're tried after the others, and purging the cache once
 * a run is done.
 */

/** An audit entry for the cron trigger, which acts without a user. */
export function cronAudit(db: Client, action: string): Audit {
    return new Audit({ db, username: 'cron', action });
}

/** One kind of row a cleanup removes once its time has passed. */
export interface PurgeJob<T> {
    /** The audit action each removal is recorded under, such as `render.purge`. */
    action: string;
    /** The row's id, for the failure entry. */
    id(item: T): string;
    /**
     * Removes the row's files and then the row. Throwing leaves the row for the next run.
     *
     * @param removed Collects each R2 key deleted, those deleted before a failure included.
     * @return The success entry's details.
     */
    purge(item: T, removed: string[]): Promise<Record<string, unknown>>;
    /** Records that removing it failed, which moves it behind the others next run. */
    markFailed(item: T): Promise<void>;
}

/**
 * Removes each due row in turn, auditing each removal under `cron`. A row whose removal throws
 * is marked failed, audited as `r2_error`, and the run goes on to the next.
 *
 * @param due The rows to remove, never-failed first (the caller's query orders them).
 * @return Every R2 key deleted, for the cache purge.
 */
export async function runPurge<T>(
    db: Client,
    due: readonly T[],
    job: PurgeJob<T>,
): Promise<string[]> {
    const removed: string[] = [];
    for (const item of due) {
        const audit = cronAudit(db, job.action);
        try {
            await audit.record('success', await job.purge(item, removed));
        } catch (error) {
            const id = job.id(item);
            console.error(`${job.action}: could not remove ${id}`, error);
            await job.markFailed(item);
            await audit.record('failure', {
                id,
                reason: 'r2_error',
                message: error instanceof Error ? error.message : String(error),
            });
        }
    }
    return removed;
}

/**
 * Purges cache tags and the CDN URLs of removed keys after a cleanup run. A failed purge is
 * audited as `catalog.cache.purge` under `cron` and otherwise ignored.
 */
export async function purgeAfterRun(
    db: Client,
    env: PurgeEnv,
    tags: string[],
    keys: string[],
): Promise<void> {
    if (tags.length === 0 && keys.length === 0) return;
    const result = await purgeCache(env, { tags, keys });
    if (result.status === 'failed') {
        await cronAudit(db, 'catalog.cache.purge').record('failure', {
            tags,
            keys,
            message: result.message,
        });
    }
}
