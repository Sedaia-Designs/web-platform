// region Imports
import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import { createRouter } from '~/lib/router.ts';
import { RELEASE_DELETE_GRACE } from '~/v2/admin/constants.ts';
import {
    consumeDanger,
    InvalidAttempt,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { releaseAudit } from './audit';
import { buildRefusal, releaseRefusal } from './builds';
import { releaseError } from './errors';
import { deleteBuildFiles, downloadsKey } from './files';
import { guardRelease } from './managers/guard';
import {
    badRequest,
    conflict,
    notFound,
    parse,
    purgeCatalog,
    readJson,
    refuse,
    staleRow,
} from './request';
import { buildId, releaseDelete, releaseId, rowVersion } from './schemas';
import {
    deleteDraftBuild,
    getBuild,
    getRelease,
    lockRelease,
    purgeReleaseRow,
    restoreBuild,
    restoreRelease,
    scheduleBuildDeletion,
    scheduleReleaseDeletion,
} from './sql';
import type { ReleaseResponse } from './types';
// endregion

/**
 * Deleting and restoring, under `/v2/admin/releases/{id}`. Deleting schedules removal, which the
 * hourly cron trigger carries out (`releases/cleanup.ts`); until then it can be restored. Every
 * route needs manage on the release's project (403 `Forbidden` otherwise; see managers/guard.ts).
 *
 * - `DELETE /{id}` with `{ updatedAt }`: schedules the release for deletion,
 *   `RELEASE_DELETE_GRACE` from now: a day for a draft, a week once published or scheduled. It
 *   leaves the public catalog at once. Answers the release. Audited as `release.delete`.
 * - `DELETE /{id}` on a release already scheduled for deletion, with `confirmVersion` (its
 *   displayed version, `R7.4.1`) and a danger confirmation (`/auth/check`): deletes it now, its
 *   files then its row, and answers 204. 400 for a mistyped version, 403 `Confirmation required`
 *   without the confirmation. When R2 fails, the row stays due for the cron trigger to finish,
 *   and this answers 502. Audited as `release.delete` with `immediate`.
 * - `POST /{id}/restore` with `{ updatedAt }`: clears the deletion. 409 unless scheduled for
 *   deletion, or once its time has come. Audited as `release.restore`.
 * - `DELETE /{id}/builds/{buildId}` with the build's `{ updatedAt }`: deletes a draft build at
 *   once, with its staged files, or schedules a published one a week out. 409 for a release's
 *   last published build (delete the release instead). Audited as `release_build.delete`.
 * - `POST /{id}/builds/{buildId}/restore` with the build's `{ updatedAt }`: restores a build
 *   scheduled for deletion. Audited as `release_build.restore`.
 *
 * Nothing about a release scheduled for deletion changes but its restore or deletion now.
 */
export const deletion = createRouter();

// region Delete a release
type DeleteOutcome =
    | { status: 'scheduled'; release: ReleaseResponse; purge: boolean }
    | { status: 'due'; release: ReleaseResponse };

deletion.delete('/:id', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release.delete');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details: Record<string, unknown> = { id: id.data };
    const body = parse(releaseDelete, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const { hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const outcome = await transaction(
        db,
        async (): Promise<Response | DeleteOutcome> => {
            const locked = await lockRelease(db, id.data, body.data.updatedAt);
            if (!locked) return notFound(c);
            if (!locked.current) return staleRow(c, audit, details, 'release');
            const { release } = locked;
            Object.assign(details, { version: release.displayVersion });

            if (release.state !== 'deleting') {
                const grace =
                    release.state === 'draft'
                        ? RELEASE_DELETE_GRACE.unpublishedGrace
                        : RELEASE_DELETE_GRACE.publishedGrace;
                await scheduleReleaseDeletion(db, id.data, grace);
                await audit.success({
                    ...details,
                    state: release.state,
                    grace,
                });
                return {
                    status: 'scheduled',
                    release: (await getRelease(db, id.data))!,
                    purge: release.state !== 'draft',
                };
            }

            // Delete now: the typed version first, so a typo doesn't use up the confirmation
            if (body.data.confirmVersion !== release.displayVersion) {
                return badRequest(
                    c,
                    audit,
                    `confirmVersion: Type ${release.displayVersion} to delete this release now`,
                    { ...details, immediate: true },
                );
            }
            if (!(await consumeDanger(db, hash))) {
                return audit.fail(
                    'denied',
                    new InvalidAttempt(c, 'Confirmation required', 403),
                    {
                        reason: 'confirmation_required',
                        ...details,
                        immediate: true,
                    },
                );
            }
            // Due from now: it can't be restored, and the cron trigger finishes it if this can't
            await scheduleReleaseDeletion(db, id.data, '0 seconds');
            return { status: 'due', release };
        },
    );

    if (outcome instanceof Response) return outcome;
    if (outcome.status === 'scheduled') {
        if (outcome.purge) {
            await purgeCatalog(c, outcome.release.projectSlug, id.data);
        }
        return c.json<ReleaseResponse>(outcome.release);
    }
    return deleteNow(c, outcome.release, details);
});

/**
 * Removes a release a second delete made due: every build's files, then its row, answering 204.
 * When R2 fails, the row stays due for the cron trigger to finish, and this answers 502. Either
 * way, the catalog and the CDN URLs of the files already removed are purged.
 */
async function deleteNow(
    c: Context<AppEnv>,
    release: ReleaseResponse,
    details: Record<string, unknown>,
): Promise<Response> {
    const audit = await releaseAudit(c, 'release.delete');
    const db = await useAdminDatabase(c);
    const removed: string[] = [];
    let response: Response;
    try {
        let objects = 0;
        for (const build of release.builds) {
            objects += await deleteBuildFiles(
                c.env.ASSETS_BUCKET,
                build,
                removed,
            );
        }
        const purged = await purgeReleaseRow(db, release.id);
        await audit.success({
            ...details,
            immediate: true,
            release,
            objects,
            purged,
        });
        response = c.body(null, 204);
    } catch (error) {
        console.error(`Could not remove release ${release.id}`, error);
        await audit.record('failure', {
            reason: 'r2_error',
            ...details,
            immediate: true,
            message: error instanceof Error ? error.message : String(error),
        });
        response = releaseError(
            c,
            502,
            'r2_error',
            "This release can't be restored any more, but its files couldn't all be removed. The hourly cleanup will finish deleting it.",
        );
    }
    const published = release.builds.some((b) => b.cdnPath !== null);
    if (published) {
        await purgeCatalog(
            c,
            release.projectSlug,
            release.id,
            removed.filter((key) => key.startsWith(downloadsKey(''))),
        );
    }
    return response;
}
// endregion

// region Restore a release
deletion.post('/:id/restore', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release.restore');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details = { id: id.data };
    const body = parse(rowVersion, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const db = await useAdminDatabase(c);
    const outcome = await transaction(
        db,
        async (): Promise<Response | ReleaseResponse> => {
            const locked = await lockRelease(db, id.data, body.data.updatedAt);
            if (!locked) return notFound(c);
            if (!locked.current) return staleRow(c, audit, details, 'release');
            if (locked.release.state !== 'deleting') {
                return conflict(
                    c,
                    audit,
                    'not_deleting',
                    'This release is not scheduled for deletion.',
                    details,
                );
            }
            if (!(await restoreRelease(db, id.data))) {
                return conflict(
                    c,
                    audit,
                    'due',
                    "This release's deletion time has come, so it can't be restored.",
                    details,
                );
            }
            await audit.success(details);
            return (await getRelease(db, id.data))!;
        },
    );

    if (outcome instanceof Response) return outcome;
    if (outcome.publishDate !== null) {
        await purgeCatalog(c, outcome.projectSlug, id.data);
    }
    return c.json<ReleaseResponse>(outcome);
});
// endregion

// region Builds
type BuildDeleteOutcome =
    | {
          status: 'removed';
          release: ReleaseResponse;
          build: { id: string; cdnPath: null };
      }
    | { status: 'scheduled'; release: ReleaseResponse };

deletion.delete('/:id/builds/:buildId', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.delete');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details: Record<string, unknown> = {
        id: id.data,
        buildId: build.data,
    };
    const body = parse(rowVersion, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const db = await useAdminDatabase(c);
    const outcome = await transaction(
        db,
        async (): Promise<Response | BuildDeleteOutcome> => {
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
            Object.assign(details, {
                buildKey: found.build.buildKey,
                fileName: found.build.fileName,
            });

            if (!found.build.published) {
                await deleteDraftBuild(db, build.data);
                await audit.success({ ...details, immediate: true });
                return {
                    status: 'removed',
                    release: (await getRelease(db, id.data))!,
                    build: { id: build.data, cdnPath: null },
                };
            }

            const others = locked.release.builds.filter(
                (b) =>
                    b.id !== build.data &&
                    b.published &&
                    b.deleteAfter === null,
            );
            if (others.length === 0) {
                return conflict(
                    c,
                    audit,
                    'last_published',
                    "This is the release's last published build. Delete the release instead.",
                    details,
                );
            }
            const grace = RELEASE_DELETE_GRACE.publishedGrace;
            await scheduleBuildDeletion(db, build.data, grace);
            await audit.success({ ...details, grace });
            return {
                status: 'scheduled',
                release: (await getRelease(db, id.data))!,
            };
        },
    );

    if (outcome instanceof Response) return outcome;
    if (outcome.status === 'removed') {
        // The row is gone, so a failure leaves only unused staging objects
        try {
            await deleteBuildFiles(c.env.ASSETS_BUCKET, outcome.build);
        } catch (error) {
            console.error(
                `Could not remove build ${build.data}'s staged files`,
                error,
            );
        }
    } else {
        await purgeCatalog(c, outcome.release.projectSlug, id.data);
    }
    return c.json<ReleaseResponse>(outcome.release);
});

deletion.post('/:id/builds/:buildId/restore', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.restore');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details = { id: id.data, buildId: build.data };
    const body = parse(rowVersion, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const db = await useAdminDatabase(c);
    const outcome = await transaction(
        db,
        async (): Promise<Response | ReleaseResponse> => {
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
            const refusal = releaseRefusal(locked.release);
            if (refusal) return refuse(c, audit, refusal, details);
            if (found.build.deleteAfter === null) {
                return conflict(
                    c,
                    audit,
                    'not_deleting',
                    'This build is not scheduled for deletion.',
                    details,
                );
            }
            if (!(await restoreBuild(db, build.data))) {
                return conflict(
                    c,
                    audit,
                    'due',
                    "This build's deletion time has come, so it can't be restored.",
                    details,
                );
            }
            await audit.success(details);
            return (await getRelease(db, id.data))!;
        },
    );

    if (outcome instanceof Response) return outcome;
    await purgeCatalog(c, outcome.projectSlug, id.data);
    return c.json<ReleaseResponse>(outcome);
});
// endregion
