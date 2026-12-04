import type { Client } from 'pg';
import {
    CATALOG_RENDERS_TAG,
    purgeCache,
    type PurgeEnv,
} from '~/lib/cache-purge.ts';
import { connect } from '~/lib/database/client.ts';
import {
    CREATIONS_PREFIX,
    RENDER_ABANDONED_AGE,
    RENDER_DELETE_GRACE,
    RENDER_PURGE_BATCH,
    RENDER_STAGING_PREFIX,
} from '~/v2/admin/constants.ts';
import { Audit } from '~/v2/admin/lib/audit.ts';
import { stagingFolder, stagingKey } from './paths.ts';
import {
    type DueRender,
    listDueRenders,
    listStaleUnpublished,
    markPurgeFailed,
    purgeRender,
    scheduleAbandoned,
} from './sql.ts';

/**
 * The cron trigger's render cleanup. It opens its own admin database client, since a scheduled
 * run has no request.
 */
export async function cleanUpRenders(env: Env & PurgeEnv): Promise<void> {
    const db = await connect(env.HYPERDRIVE_ADMIN.connectionString);
    try {
        await scheduleAbandonedCreates(db, env.ASSETS_BUCKET);
        await purgeDueRenders(db, env.ASSETS_BUCKET, env);
    } finally {
        await db.end();
    }
}

/**
 * Schedules for deletion each unpublished render that has gone `RENDER_ABANDONED_AGE` unchanged
 * without its image in staging: a create whose upload never happened, or an image change whose
 * upload didn't finish. It gets the unpublished grace like any deleted render, so
 * it shows as deleted in the admin panel and can be restored meanwhile.
 */
export async function scheduleAbandonedCreates(
    db: Client,
    bucket: R2Bucket,
): Promise<void> {
    const stale = await listStaleUnpublished(db, RENDER_ABANDONED_AGE);
    for (const render of stale) {
        if ((await bucket.head(stagingKey(render))) !== null) continue;
        const scheduled = await scheduleAbandoned(
            db,
            render.id,
            RENDER_ABANDONED_AGE,
            RENDER_DELETE_GRACE.unpublishedGrace,
        );
        if (scheduled) {
            await cronAudit(db, 'render.delete').record('success', {
                id: render.id,
                reason: 'abandoned',
            });
        }
    }
}

/**
 * Removes each render whose `delete_after` has passed, up to `RENDER_PURGE_BATCH` a run: its
 * staging folder and, once published, its CDN folder, then its row. A render whose files can't
 * all be removed keeps its row and is tried again next run, behind the renders that haven't
 * failed, so failing renders can't fill every batch. Once a published render's files are
 * gone, the catalog's cache tag and their CDN URLs are purged once, after the batch. A failed
 * purge is audited as `catalog.cache.purge` and otherwise ignored.
 */
export async function purgeDueRenders(
    db: Client,
    bucket: R2Bucket,
    env: PurgeEnv = {},
): Promise<void> {
    const due = await listDueRenders(db, RENDER_PURGE_BATCH);
    const removed: string[] = [];
    for (const render of due) {
        const audit = cronAudit(db, 'render.purge');
        try {
            const objects = await removeRenderFiles(bucket, render, removed);
            const purged = await purgeRender(db, render.id);
            await audit.record('success', {
                id: render.id,
                slug: render.slug,
                basePath: render.basePath,
                objects,
                purged,
            });
        } catch (error) {
            console.error(`Could not remove render ${render.id}`, error);
            await markPurgeFailed(db, render.id);
            await audit.record('failure', {
                id: render.id,
                reason: 'r2_error',
                message: error instanceof Error ? error.message : String(error),
            });
        }
    }

    // Staging keys are skipped, since the CDN doesn't serve them
    const keys = removed.filter((key) =>
        key.startsWith(`${CREATIONS_PREFIX}/`),
    );
    if (keys.length === 0) return;
    const tags = [CATALOG_RENDERS_TAG];
    const result = await purgeCache(env, { tags, keys });
    if (result.status === 'failed') {
        await cronAudit(db, 'catalog.cache.purge').record('failure', {
            tags,
            keys,
            message: result.message,
        });
    }
}

/**
 * Deletes a render's files from R2: its staging folder and, once published, its CDN folder. The
 * row is left for `purgeRender`, so a render whose files can't all be removed stays listed.
 *
 * @param removed Collects each deleted key, those deleted before a failure included.
 * @return How many objects were deleted.
 */
export async function removeRenderFiles(
    bucket: R2Bucket,
    render: Pick<DueRender, 'id' | 'basePath'>,
    removed?: string[],
): Promise<number> {
    const folders = [stagingFolder(render)];
    if (render.basePath !== null) {
        folders.push(`${CREATIONS_PREFIX}${render.basePath}`);
    }
    let objects = 0;
    for (const folder of folders) {
        objects += await deleteFolder(bucket, folder, removed);
    }
    return objects;
}

/**
 * Deletes every R2 object under one render folder.
 *
 * @param removed Collects each deleted key, those deleted before a failure included.
 * @return How many objects were deleted.
 * @throws {Error} For a folder that isn't one render's, so a bad path can't empty the bucket.
 */
export async function deleteFolder(
    bucket: R2Bucket,
    folder: string,
    removed?: string[],
): Promise<number> {
    const staging = new RegExp(`^${RENDER_STAGING_PREFIX}[0-9a-f-]{36}/$`);
    const published = new RegExp(
        `^${CREATIONS_PREFIX}/[0-9]{4}/renders/[a-z0-9]+(-[a-z0-9]+)*/$`,
    );
    if (!staging.test(folder) && !published.test(folder)) {
        throw new Error(`Refusing to delete ${folder}: not a render folder`);
    }

    let deleted = 0;
    let cursor: string | undefined;
    do {
        const page = await bucket.list({ prefix: folder, cursor });
        const keys = page.objects.map((object) => object.key);
        if (keys.length > 0) {
            await bucket.delete(keys);
            removed?.push(...keys);
            deleted += keys.length;
        }
        cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return deleted;
}

/** An audit entry for the cron trigger, which acts without a user. */
function cronAudit(db: Client, action: string): Audit {
    return new Audit({ db, username: 'cron', action });
}
