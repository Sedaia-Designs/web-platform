// region Imports
import type { Context } from 'hono';
import type { Client } from 'pg';
import type { AppEnv } from '~/env.ts';
import { createRouter } from '~/lib/router.ts';
import { transaction, useAdminDatabase, type Audit } from '~/v2/admin/lib';
import { releaseAudit } from './audit';
import { buildRefusal, releaseRefusal } from './builds';
import { conflictMessage, releaseError } from './errors';
import { cdnPath, copyObject, downloadsKey, stagingKey } from './files';
import { guardRelease } from './managers/guard';
import { checkLabels } from './labels';
import {
    badRequest,
    conflict,
    notFound,
    parse,
    purgeCatalog,
    r2Failure,
    readJson,
    refuse,
    staleRow,
} from './request';
import { buildId, releaseId, releasePublish, rowVersion } from './schemas';
import {
    catalogToday,
    getBuild,
    getRelease,
    lockCdnPaths,
    lockPublishing,
    lockRelease,
    publishBuilds,
    publishRelease,
    setLabels,
    unscheduleRelease,
    type LockedRelease,
    type PublishedBuild,
} from './sql';
import type { ReleaseBuild, ReleaseResponse } from './types';
// endregion

/**
 * Publishing, under `/v2/admin/releases/{id}`. Saving never publishes; only these routes do, and
 * each needs manage on the release's project (403 `Forbidden` otherwise; see
 * managers/guard.ts). Each answers the release as stored, as a {@link ReleaseResponse}, and
 * purges its project's public catalog.
 *
 * - `POST /{id}/publish` with `{ updatedAt, date?, labels }`: publishes a draft today, or
 *   schedules it for a later `date` (in the catalog's zone). Every build not being deleted needs
 *   a verified upload (409 `not_publishable`, with their keys), and there must be one. Each file
 *   is copied from staging to its CDN path (see `cdnPath`), never over an object already there
 *   (409 `object_exists`, with the paths). A failed copy removes the copies already made and
 *   answers 502 `r2_error`. Then one transaction sets `publish_date`, each build's `cdn_path` and
 *   `published_at`, and the labels, moving exclusive ones; after it the staged files are deleted
 *   (a failure is only logged). 409 `stale_row` when the release changed since `updatedAt`, and
 *   `conflict` once it's published or scheduled, or while another publish of it runs. Audited as
 *   `release.publish`, or `release.schedule` for a later date.
 * - `POST /{id}/unschedule` with `{ updatedAt }`: makes a scheduled release a draft again. Its
 *   files are copied back to staging, the row loses its date, its builds their paths and it its
 *   labels, then the CDN copies are deleted. 409 unless it's scheduled: a live release has no
 *   unpublish (hide or delete it). Audited as `release.unschedule`.
 * - `POST /{id}/builds/{buildId}/publish` with the build's `{ updatedAt }`: publishes one draft
 *   build added to a live release (the beta RC flow), as above for that build only. 409 for a
 *   draft or scheduled release (publish the release itself). Audited as `release_build.publish`.
 */
export const publish = createRouter();

// region Files
/** One file to copy as part of a publish, and where it ends up. */
interface Target {
    build: ReleaseBuild;
    /** The staging key. */
    from: string;
    /** The CDN key, with `downloads/`. */
    to: string;
    /** The CDN path, without `downloads/`. */
    cdnPath: string;
}

/** Where each build of a locked release goes when it's published. */
function targetsFor(
    locked: LockedRelease,
    builds: readonly ReleaseBuild[],
): Target[] {
    const { release } = locked;
    const branch = locked.branches.find((b) => b.key === release.branchKey)!;
    return builds.map((build) => {
        const path = cdnPath(locked, branch, release.version, build.fileName);
        return {
            build,
            from: stagingKey(build.id, build.fileName),
            to: downloadsKey(path),
            cdnPath: path,
        };
    });
}

/**
 * Removes the copies of a publish or unschedule that didn't go through. A failure here is only
 * logged, so the caller can still answer with its own error.
 */
async function removeCopies(
    bucket: R2Bucket,
    releaseId: string,
    copies: string[],
): Promise<void> {
    if (copies.length === 0) return;
    try {
        await bucket.delete(copies.splice(0));
    } catch (error) {
        console.error(
            `Could not remove release ${releaseId}'s partial copies`,
            error,
        );
    }
}

/**
 * Deletes the objects a committed publish or unschedule moved away from. A failure is only
 * logged: the change stands, and the leftovers go when the release is deleted.
 */
async function removeMoved(
    bucket: R2Bucket,
    releaseId: string,
    keys: string[],
): Promise<void> {
    if (keys.length === 0) return;
    try {
        await bucket.delete(keys);
    } catch (error) {
        console.error(
            `Could not remove release ${releaseId}'s moved files`,
            error,
        );
    }
}

/**
 * Copies builds' staged files to their CDN paths under each path's lock, refusing any path that
 * already holds an object, so a published download is never overwritten. A failed copy removes
 * the copies already made.
 *
 * @param copies Collects each CDN key copied to, so the caller can remove them when its
 *     transaction throws.
 * @return The refusal to answer with, or the builds with their paths.
 */
async function copyToCdn(
    c: Context<AppEnv>,
    audit: Audit,
    db: Client,
    targets: readonly Target[],
    details: Record<string, unknown>,
    copies: string[],
): Promise<Response | PublishedBuild[]> {
    await lockCdnPaths(
        db,
        targets.map((t) => t.cdnPath),
    );
    const bucket = c.env.ASSETS_BUCKET;
    try {
        const heads = await Promise.all(targets.map((t) => bucket.head(t.to)));
        const taken = targets
            .filter((_, i) => heads[i] !== null)
            .map((t) => t.cdnPath);
        if (taken.length > 0) {
            await audit.record('failure', {
                reason: 'object_exists',
                paths: taken,
                ...details,
            });
            return releaseError(
                c,
                409,
                'object_exists',
                `A file is already published at ${taken.join(', ')}, and a published download is never replaced. Rename the build's file or change the version.`,
                { paths: taken },
            );
        }

        for (const target of targets) {
            await copyObject(
                bucket,
                target.from,
                target.to,
                target.build.contentType,
            );
            copies.push(target.to);
        }
    } catch (error) {
        await removeCopies(bucket, details.id as string, copies);
        return r2Failure(c, audit, error, details);
    }
    return targets.map((t) => ({ id: t.build.id, cdnPath: t.cdnPath }));
}
// endregion

// region Refusals
/** The 409 while another publish, build publish or unschedule of the release runs. */
function busy(
    c: Context<AppEnv>,
    audit: Audit,
    details: Record<string, unknown>,
): Promise<Response> {
    return conflict(
        c,
        audit,
        'busy',
        'This release is being published or unscheduled by another request. Reload it in a moment.',
        details,
    );
}

/** The 409 for builds without a verified file, or a release without builds. */
async function notPublishable(
    c: Context<AppEnv>,
    audit: Audit,
    keys: string[],
    message: string,
    details: Record<string, unknown>,
): Promise<Response> {
    await audit.record('failure', {
        reason: 'not_publishable',
        builds: keys,
        ...details,
    });
    return releaseError(c, 409, 'not_publishable', message, { builds: keys });
}

/** Refuses builds that can't go out yet: none at all, or any without a verified upload. */
function unpublishable(
    c: Context<AppEnv>,
    audit: Audit,
    builds: readonly ReleaseBuild[],
    details: Record<string, unknown>,
): Promise<Response> | null {
    if (builds.length === 0) {
        return notPublishable(
            c,
            audit,
            [],
            'Add a build and upload its file before publishing.',
            details,
        );
    }
    const missing = builds.filter((b) => !b.uploaded).map((b) => b.buildKey);
    if (missing.length === 0) return null;
    return notPublishable(
        c,
        audit,
        missing,
        `Upload a file for ${missing.join(', ')} before publishing.`,
        details,
    );
}
// endregion

// region Publish
/** A committed change, with the objects to delete and purge after it. */
interface Done {
    release: ReleaseResponse;
    /** Objects the change moved away from, deleted once it's committed. */
    moved: string[];
    /** CDN keys whose cached copies are purged. */
    purge: string[];
}

publish.post('/:id/publish', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    let audit = await releaseAudit(c, 'release.publish');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(releasePublish, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, { id: id.data });

    const { updatedAt, labels } = body.data;
    const details: Record<string, unknown> = { id: id.data };
    const db = await useAdminDatabase(c);
    const bucket = c.env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Response | Done;
    try {
        outcome = await transaction(db, async (): Promise<Response | Done> => {
            if (!(await lockPublishing(db, id.data))) {
                return busy(c, audit, details);
            }
            const locked = await lockRelease(db, id.data, updatedAt);
            if (!locked) return notFound(c);
            if (!locked.current) return staleRow(c, audit, details, 'release');
            const refusal = releaseRefusal(locked.release);
            if (refusal) return refuse(c, audit, refusal, details);
            if (locked.release.state !== 'draft') {
                return conflict(
                    c,
                    audit,
                    'published',
                    'This release is already published or scheduled.',
                    details,
                );
            }

            // The public catalog compares with the database's date, so this does too
            const today = await catalogToday(db);
            const date = body.data.date ?? today;
            if (date < today) {
                return badRequest(
                    c,
                    audit,
                    `date: Choose a date on or after ${today}`,
                    { ...details, date },
                );
            }
            const scheduled = date > today;
            if (scheduled) audit = await releaseAudit(c, 'release.schedule');
            Object.assign(details, { date, scheduled });

            const check = checkLabels(
                labels,
                scheduled ? 'scheduled' : 'published',
            );
            if (!check.ok) {
                return badRequest(c, audit, check.message, {
                    ...details,
                    labels,
                });
            }

            const builds = locked.release.builds.filter(
                (b) => b.deleteAfter === null,
            );
            const refused = unpublishable(c, audit, builds, details);
            if (refused) return refused;

            const targets = targetsFor(locked, builds);
            const published = await copyToCdn(
                c,
                audit,
                db,
                targets,
                details,
                copies,
            );
            if (published instanceof Response) return published;

            await publishRelease(db, id.data, date, published);
            const { session } = c.get('adminSession')!;
            const movedFrom =
                labels.length > 0
                    ? await setLabels(
                          db,
                          {
                              id: id.data,
                              projectId: locked.projectId,
                              branchKey: locked.release.branchKey,
                          },
                          labels,
                          session.user_id,
                      )
                    : {};
            await audit.success({
                ...details,
                paths: published.map((p) => p.cdnPath),
                labels,
                movedFrom,
            });
            return {
                release: (await getRelease(db, id.data))!,
                moved: targets.map((t) => t.from),
                purge: [],
            };
        });
    } catch (error) {
        // Nothing was saved, so the copies made before the throw have nothing pointing at them
        await removeCopies(bucket, id.data, copies);
        const message = conflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, details);
    }
    return finish(c, id.data, outcome);
});

/** Answers a committed change once its moved objects are deleted and the catalog purged. */
async function finish(
    c: Context<AppEnv>,
    releaseId: string,
    outcome: Response | Done,
): Promise<Response> {
    if (outcome instanceof Response) return outcome;
    await removeMoved(c.env.ASSETS_BUCKET, releaseId, outcome.moved);
    await purgeCatalog(
        c,
        outcome.release.projectSlug,
        releaseId,
        outcome.purge,
    );
    return c.json<ReleaseResponse>(outcome.release);
}
// endregion

// region Publish one build
publish.post('/:id/builds/:buildId/publish', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.publish');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details = { id: id.data, buildId: build.data };
    const body = parse(rowVersion, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const db = await useAdminDatabase(c);
    const bucket = c.env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Response | Done;
    try {
        outcome = await transaction(db, async (): Promise<Response | Done> => {
            if (!(await lockPublishing(db, id.data))) {
                return busy(c, audit, details);
            }
            const locked = await lockRelease(db, id.data);
            if (!locked) return notFound(c);
            const found = await getBuild(
                db,
                id.data,
                build.data,
                body.data.updatedAt,
            );
            if (!found) return notFound(c);
            if (!found.current) return staleRow(c, audit, details, 'build');
            const refusal =
                releaseRefusal(locked.release) ?? buildRefusal(found.build);
            if (refusal) return refuse(c, audit, refusal, details);

            const { state } = locked.release;
            if (state !== 'published' && state !== 'hidden') {
                return conflict(
                    c,
                    audit,
                    'not_live',
                    'Only a build added to a published release is published on its own. Publish the release instead.',
                    details,
                );
            }
            if (found.build.published) {
                return conflict(
                    c,
                    audit,
                    'published',
                    'This build is already published.',
                    details,
                );
            }
            const refused = unpublishable(c, audit, [found.build], details);
            if (refused) return refused;

            const targets = targetsFor(locked, [found.build]);
            const published = await copyToCdn(
                c,
                audit,
                db,
                targets,
                details,
                copies,
            );
            if (published instanceof Response) return published;

            await publishBuilds(db, published);
            await audit.success({ ...details, path: published[0]!.cdnPath });
            return {
                release: (await getRelease(db, id.data))!,
                moved: targets.map((t) => t.from),
                purge: [],
            };
        });
    } catch (error) {
        await removeCopies(bucket, id.data, copies);
        const message = conflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, details);
    }
    return finish(c, id.data, outcome);
});
// endregion

// region Unschedule
publish.post('/:id/unschedule', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release.unschedule');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details = { id: id.data };
    const body = parse(rowVersion, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const db = await useAdminDatabase(c);
    const bucket = c.env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Response | Done;
    try {
        outcome = await transaction(db, async (): Promise<Response | Done> => {
            if (!(await lockPublishing(db, id.data))) {
                return busy(c, audit, details);
            }
            const locked = await lockRelease(db, id.data, body.data.updatedAt);
            if (!locked) return notFound(c);
            if (!locked.current) return staleRow(c, audit, details, 'release');
            const refusal = releaseRefusal(locked.release);
            if (refusal) return refuse(c, audit, refusal, details);
            const { release } = locked;
            if (release.state !== 'scheduled') {
                return conflict(
                    c,
                    audit,
                    'not_scheduled',
                    release.state === 'draft'
                        ? 'This release is not scheduled.'
                        : 'This release is live, and a live release has no unpublish. Hide or delete it instead.',
                    details,
                );
            }

            // Back to staging before the row changes, so a draft always has its files there
            const published = release.builds.filter((b) => b.cdnPath !== null);
            const moves = published.map((b) => ({
                from: downloadsKey(b.cdnPath!),
                to: stagingKey(b.id, b.fileName),
            }));
            try {
                for (const move of moves) {
                    await copyObject(bucket, move.from, move.to);
                    copies.push(move.to);
                }
            } catch (error) {
                await removeCopies(bucket, id.data, copies);
                return r2Failure(c, audit, error, details);
            }

            await unscheduleRelease(db, id.data);
            await audit.success({
                ...details,
                from: release.publishDate,
                paths: published.map((b) => b.cdnPath),
                labelsRemoved: release.labels,
            });
            const cdnKeys = moves.map((m) => m.from);
            return {
                release: (await getRelease(db, id.data))!,
                moved: cdnKeys,
                purge: cdnKeys,
            };
        });
    } catch (error) {
        // The CDN copies are untouched, so only the staged copies go
        await removeCopies(bucket, id.data, copies);
        throw error;
    }
    return finish(c, id.data, outcome);
});
// endregion
