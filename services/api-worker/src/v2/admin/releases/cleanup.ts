// region Imports
import type { Client } from 'pg';
import { catalogReleasesTag, type PurgeEnv } from '~/lib/cache-purge.ts';
import {
    RELEASE_DOWNLOADS_PREFIX,
    RELEASE_PURGE_BATCH,
    RELEASE_UPLOAD_CLEANUP_BATCH,
} from '~/v2/admin/constants.ts';
import { cronAudit, purgeAfterRun, runPurge } from '~/v2/admin/lib/purge.ts';
import { deleteBuildFiles } from './files';
import {
    claimExpiredUpload,
    listDueBuilds,
    listDueReleases,
    listExpiredUploads,
    markBuildPurgeFailed,
    markReleasePurgeFailed,
    purgeBuildRow,
    purgeReleaseRow,
} from './sql';
// endregion

/**
 * The cron trigger's release cleanup, run by `cleanUp` (`v2/admin/cleanup.ts`): releases and
 * builds whose `delete_after` has passed, then build uploads abandoned past their window. Once
 * done, the catalog tags of the projects that lost published files, and those files' CDN URLs,
 * are purged in one request.
 */
export async function cleanUpReleases(
    db: Client,
    env: Env & PurgeEnv,
): Promise<void> {
    const bucket = env.ASSETS_BUCKET;
    const releases = await purgeDueReleases(db, bucket);
    const builds = await purgeDueBuilds(db, bucket);
    await clearAbandonedUploads(db, bucket);

    const keys = [...releases.removed, ...builds.removed].filter((key) =>
        key.startsWith(RELEASE_DOWNLOADS_PREFIX),
    );
    const projects = new Set([...releases.projects, ...builds.projects]);
    await purgeAfterRun(
        db,
        env,
        [...projects].sort().map(catalogReleasesTag),
        keys,
    );
}

/** What a purge run removed: R2 keys, and the projects whose public catalog changed. */
interface Removed {
    removed: string[];
    projects: string[];
}

/**
 * Removes each release whose time has passed, up to `RELEASE_PURGE_BATCH` a run: every build's
 * staging folder and CDN file, then the row, which takes its builds and labels with it. A release
 * whose files can't all be removed keeps its row, marked failed, and is tried again next run
 * behind the others. Audited as `release.purge` with the whole row and its builds' rows.
 */
export async function purgeDueReleases(
    db: Client,
    bucket: R2Bucket,
): Promise<Removed> {
    const due = await listDueReleases(db, RELEASE_PURGE_BATCH);
    const removed = await runPurge(db, due, {
        action: 'release.purge',
        id: (release) => release.id,
        purge: async (release, removed) => {
            let objects = 0;
            for (const build of release.builds) {
                objects += await deleteBuildFiles(
                    bucket,
                    { id: build.id, cdnPath: build.cdn_path },
                    removed,
                );
            }
            const purged = await purgeReleaseRow(db, release.id);
            return {
                id: release.id,
                project: release.projectSlug,
                row: release.row,
                builds: release.builds,
                objects,
                purged,
            };
        },
        markFailed: (release) => markReleasePurgeFailed(db, release.id),
    });
    return {
        removed,
        projects: due
            .filter((r) => r.builds.some((b) => b.cdn_path !== null))
            .map((r) => r.projectSlug),
    };
}

/**
 * Removes each build whose time has passed on its own, up to `RELEASE_PURGE_BATCH` a run: its
 * staging folder and CDN file, then its row, as for releases. Audited as `release.purge` with
 * the build's whole row.
 */
export async function purgeDueBuilds(
    db: Client,
    bucket: R2Bucket,
): Promise<Removed> {
    const due = await listDueBuilds(db, RELEASE_PURGE_BATCH);
    const removed = await runPurge(db, due, {
        action: 'release.purge',
        id: (build) => build.id,
        purge: async (build, removed) => {
            const objects = await deleteBuildFiles(
                bucket,
                { id: build.id, cdnPath: build.row.cdn_path },
                removed,
            );
            const purged = await purgeBuildRow(db, build.id);
            return {
                id: build.row.release_id,
                buildId: build.id,
                project: build.projectSlug,
                build: build.row,
                objects,
                purged,
            };
        },
        markFailed: (build) => markBuildPurgeFailed(db, build.id),
    });
    return {
        removed,
        projects: due
            .filter((b) => b.row.cdn_path !== null)
            .map((b) => b.projectSlug),
    };
}

/**
 * Clears build uploads started but not finished within `RELEASE_UPLOAD_FINISH_WINDOW`: the row
 * first, so an upload of the same key started meanwhile keeps its object, then the object,
 * unless a verified build still points at its key. Audited as `release_build.upload` with
 * `stage` `abandoned`; a failed object delete is logged and audited as `r2_error`, and the
 * object goes when its build does.
 */
export async function clearAbandonedUploads(
    db: Client,
    bucket: R2Bucket,
): Promise<void> {
    const expired = await listExpiredUploads(db, RELEASE_UPLOAD_CLEANUP_BATCH);
    for (const upload of expired) {
        const claimed = await claimExpiredUpload(db, upload.id);
        if (!claimed) continue;
        const audit = cronAudit(db, 'release_build.upload');
        const details = {
            stage: 'abandoned',
            uploadId: upload.id,
            key: upload.key,
        };
        if (claimed.verified) {
            await audit.record('success', { ...details, objectRemoved: false });
            continue;
        }
        try {
            await bucket.delete(upload.key);
            await audit.record('success', { ...details, objectRemoved: true });
        } catch (error) {
            console.error(`Could not remove the upload ${upload.key}`, error);
            await audit.record('failure', {
                ...details,
                reason: 'r2_error',
                message: error instanceof Error ? error.message : String(error),
            });
        }
    }
}
