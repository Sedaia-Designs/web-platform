import { transaction } from '~/v2/admin/lib';
import { buildRefusal, releaseRefusal } from '../builds';
import { conflictMessage } from '../errors';
import { copyObject, downloadsKey, stagingKey } from '../files';
import { checkLabels } from '../labels';
import type { ReleasePublishInput } from '../schemas';
import {
    catalogToday,
    getBuild,
    getRelease,
    lockPublishing,
    lockRelease,
    publishBuilds,
    publishRelease as markPublished,
    setLabels,
    unscheduleRelease as markUnscheduled,
} from '../sql';
import type { ReleaseBuild, ReleaseResponse } from '../types';
import { actorUserId } from './actor';
import { copyToCdn, removeCopies, removeMoved, targetsFor } from './cdn';
import {
    missing,
    type Outcome,
    type Refused,
    type ReleaseContext,
} from './outcome';
import { badRequest, conflict, r2Failure, refuse, staleRow } from './refusals';

// region Refusals
/** {@link Refused} 409 while another publish, build publish or unschedule of the release runs. */
function busy(
    ctx: ReleaseContext,
    details: Record<string, unknown>,
): Promise<Refused> {
    return conflict(
        ctx.audit,
        'busy',
        'This release is being published or unscheduled by another request. Reload it in a moment.',
        details,
    );
}

/** {@link Refused} 409 for builds without a verified file, or a release without builds. */
async function notPublishable(
    ctx: ReleaseContext,
    keys: string[],
    message: string,
    details: Record<string, unknown>,
): Promise<Refused> {
    await ctx.audit.record('failure', {
        reason: 'not_publishable',
        builds: keys,
        ...details,
    });
    return {
        ok: false,
        status: 409,
        code: 'not_publishable',
        message,
        extra: { builds: keys },
    };
}

/** Refuses builds that can't go out yet: none at all, or any without a verified upload. */
function unpublishable(
    ctx: ReleaseContext,
    builds: readonly ReleaseBuild[],
    details: Record<string, unknown>,
): Promise<Refused> | null {
    if (builds.length === 0) {
        return notPublishable(
            ctx,
            [],
            'Add a build and upload its file before publishing.',
            details,
        );
    }
    const missingKeys = builds
        .filter((b) => !b.uploaded)
        .map((b) => b.buildKey);
    if (missingKeys.length === 0) return null;
    return notPublishable(
        ctx,
        missingKeys,
        `Upload a file for ${missingKeys.join(', ')} before publishing.`,
        details,
    );
}
// endregion

// region Done
/** What a committed publish or unschedule returns. */
export interface Published {
    release: ReleaseResponse;
    /** CDN keys whose cached copies the caller purges. */
    purge: string[];
}

/** A committed change, with the objects to delete and purge after it. */
interface Done extends Published {
    /** Objects the change moved away from, deleted once it's committed. */
    moved: string[];
}

/** Deletes a committed change's moved objects, then hands back what the caller purges. */
async function finish(
    ctx: ReleaseContext,
    releaseId: string,
    done: Refused | Done,
): Promise<Outcome<Published>> {
    if (!('release' in done)) return done;
    await removeMoved(ctx.env.ASSETS_BUCKET, releaseId, done.moved);
    return { ok: true, release: done.release, purge: done.purge };
}
// endregion

// region Publish
/**
 * Publishes a draft release today, or schedules it for a later date: copies each build's file
 * from staging to its CDN path, then in one transaction sets the date, the builds' paths and the
 * labels. Records `release.publish`, or `release.schedule` for a later date, as a `success`
 * inside the transaction; failures are recorded there too, which then commits.
 *
 * @param input The parsed request body.
 * @return The release as stored, or the refusal, audited as a `failure` unless it's a 404.
 */
export async function publishRelease(
    ctx: ReleaseContext,
    releaseId: string,
    input: ReleasePublishInput,
): Promise<Outcome<Published>> {
    const { db, env } = ctx;
    // Switches to the schedule audit once the date is known to be later than today
    let audit = ctx.audit;
    const at = () => ({ ...ctx, audit });
    const { updatedAt, labels } = input;
    const details: Record<string, unknown> = { id: releaseId };
    const bucket = env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Refused | Done;
    try {
        outcome = await transaction(db, async (): Promise<Refused | Done> => {
            if (!(await lockPublishing(db, releaseId))) {
                return busy(at(), details);
            }
            const locked = await lockRelease(db, releaseId, updatedAt);
            if (!locked) return missing();
            if (!locked.current) return staleRow(audit, details, 'release');
            const refusal = releaseRefusal(locked.release);
            if (refusal) return refuse(audit, refusal, details);
            if (locked.release.state !== 'draft') {
                return conflict(
                    audit,
                    'published',
                    'This release is already published or scheduled.',
                    details,
                );
            }

            // The public catalog compares with the database's date, so this does too
            const today = await catalogToday(db);
            const date = input.date ?? today;
            if (date < today) {
                return badRequest(
                    audit,
                    `date: Choose a date on or after ${today}`,
                    { ...details, date },
                );
            }
            const scheduled = date > today;
            if (scheduled) {
                audit = await ctx.auditFor('release.schedule');
            }
            Object.assign(details, { date, scheduled });

            const check = checkLabels(
                labels,
                scheduled ? 'scheduled' : 'published',
            );
            if (!check.ok) {
                return badRequest(audit, check.message, {
                    ...details,
                    labels,
                });
            }

            const builds = locked.release.builds.filter(
                (b) => b.deleteAfter === null,
            );
            const refused = unpublishable(at(), builds, details);
            if (refused) return refused;

            const targets = targetsFor(locked, builds);
            const published = await copyToCdn(
                db,
                bucket,
                audit,
                targets,
                details,
                copies,
            );
            if (!Array.isArray(published)) return published;

            await markPublished(db, releaseId, date, published);
            const movedFrom =
                labels.length > 0
                    ? await setLabels(
                          db,
                          {
                              id: releaseId,
                              projectId: locked.projectId,
                              branchKey: locked.release.branchKey,
                          },
                          labels,
                          actorUserId(ctx.actor),
                      )
                    : {};
            await audit.success({
                ...details,
                paths: published.map((p) => p.cdnPath),
                labels,
                movedFrom,
            });
            return {
                release: (await getRelease(db, releaseId))!,
                moved: targets.map((t) => t.from),
                purge: [],
            };
        });
    } catch (error) {
        // Nothing was saved, so the copies made before the throw have nothing pointing at them
        await removeCopies(bucket, releaseId, copies);
        const message = conflictMessage(error);
        if (!message) throw error;
        return conflict(audit, 'conflict', message, details);
    }
    return finish(ctx, releaseId, outcome);
}
// endregion

// region Publish one build
/**
 * Publishes one draft build added to a live release (the beta RC flow), and records
 * `release_build.publish` as a `success` inside the transaction.
 *
 * @param updatedAt The build's row version.
 * @return The release as stored, or the refusal, audited as a `failure` unless it's a 404.
 */
export async function publishBuild(
    ctx: ReleaseContext,
    releaseId: string,
    buildId: string,
    updatedAt: string,
): Promise<Outcome<Published>> {
    const { db, audit, env } = ctx;
    const details = { id: releaseId, buildId };
    const bucket = env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Refused | Done;
    try {
        outcome = await transaction(db, async (): Promise<Refused | Done> => {
            if (!(await lockPublishing(db, releaseId))) {
                return busy(ctx, details);
            }
            const locked = await lockRelease(db, releaseId);
            if (!locked) return missing();
            const found = await getBuild(db, releaseId, buildId, updatedAt);
            if (!found) return missing();
            if (!found.current) return staleRow(audit, details, 'build');
            const refusal =
                releaseRefusal(locked.release) ?? buildRefusal(found.build);
            if (refusal) return refuse(audit, refusal, details);

            const { state } = locked.release;
            if (state !== 'published' && state !== 'hidden') {
                return conflict(
                    audit,
                    'not_live',
                    'Only a build added to a published release is published on its own. Publish the release instead.',
                    details,
                );
            }
            if (found.build.published) {
                return conflict(
                    audit,
                    'published',
                    'This build is already published.',
                    details,
                );
            }
            const refused = unpublishable(ctx, [found.build], details);
            if (refused) return refused;

            const targets = targetsFor(locked, [found.build]);
            const published = await copyToCdn(
                db,
                bucket,
                audit,
                targets,
                details,
                copies,
            );
            if (!Array.isArray(published)) return published;

            await publishBuilds(db, published);
            await audit.success({ ...details, path: published[0]!.cdnPath });
            return {
                release: (await getRelease(db, releaseId))!,
                moved: targets.map((t) => t.from),
                purge: [],
            };
        });
    } catch (error) {
        await removeCopies(bucket, releaseId, copies);
        const message = conflictMessage(error);
        if (!message) throw error;
        return conflict(audit, 'conflict', message, details);
    }
    return finish(ctx, releaseId, outcome);
}
// endregion

// region Unschedule
/**
 * Makes a scheduled release a draft again: copies its files back to staging, clears its date,
 * the builds' paths and its labels, and records `release.unschedule` as a `success` inside the
 * transaction. The CDN copies are deleted after it commits, and their keys are returned to
 * purge.
 *
 * @param updatedAt The release's row version.
 * @return The release as stored, or the refusal, audited as a `failure` unless it's a 404.
 */
export async function unscheduleRelease(
    ctx: ReleaseContext,
    releaseId: string,
    updatedAt: string,
): Promise<Outcome<Published>> {
    const { db, audit, env } = ctx;
    const details = { id: releaseId };
    const bucket = env.ASSETS_BUCKET;
    const copies: string[] = [];
    let outcome: Refused | Done;
    try {
        outcome = await transaction(db, async (): Promise<Refused | Done> => {
            if (!(await lockPublishing(db, releaseId))) {
                return busy(ctx, details);
            }
            const locked = await lockRelease(db, releaseId, updatedAt);
            if (!locked) return missing();
            if (!locked.current) return staleRow(audit, details, 'release');
            const refusal = releaseRefusal(locked.release);
            if (refusal) return refuse(audit, refusal, details);
            const { release } = locked;
            if (release.state !== 'scheduled') {
                return conflict(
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
                await removeCopies(bucket, releaseId, copies);
                return r2Failure(audit, error, details);
            }

            await markUnscheduled(db, releaseId);
            await audit.success({
                ...details,
                from: release.publishDate,
                paths: published.map((b) => b.cdnPath),
                labelsRemoved: release.labels,
            });
            const cdnKeys = moves.map((m) => m.from);
            return {
                release: (await getRelease(db, releaseId))!,
                moved: cdnKeys,
                purge: cdnKeys,
            };
        });
    } catch (error) {
        // The CDN copies are untouched, so only the staged copies go
        await removeCopies(bucket, releaseId, copies);
        throw error;
    }
    return finish(ctx, releaseId, outcome);
}
// endregion
