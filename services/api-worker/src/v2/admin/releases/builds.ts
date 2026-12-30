// region Imports
import { createRouter } from '~/lib/router.ts';
import { SINGLE_BUILD_KEY } from '~/v2/admin/constants.ts';
import { transaction, useAdminDatabase } from '~/v2/admin/lib';
import { changedFields, releaseAudit } from './audit';
import { buildConflictMessage, SINGLE_BUILD_MESSAGE } from './errors';
import { stagingKey } from './files';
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
    type Refusal,
} from './request';
import {
    buildCreate,
    buildEdit,
    buildId,
    buildOrder,
    releaseId,
    type BuildCreateInput,
} from './schemas';
import {
    getBuild,
    getRelease,
    insertBuilds,
    lockRelease,
    orderBuilds,
    updateBuild,
    type BuildColumns,
    type LockedRelease,
    type NewBuild,
} from './sql';
import type { ReleaseBuild, ReleaseResponse } from './types';
// endregion

/**
 * A release's builds, under `/v2/admin/releases/{id}/builds`. Every write needs manage on the
 * release's project (403 `Forbidden` otherwise; see managers/guard.ts). Each write answers the
 * release as stored, as a {@link ReleaseResponse}; none can change a release scheduled for
 * deletion (409). Files are uploaded by uploads.ts.
 *
 * - `POST /{id}/builds`: adds a build after the last one, without its file, and answers 201.
 *   The key may be left out for a single-build project (`SINGLE_BUILD_KEY`). 409 for a second
 *   build of a single-build project, for a scheduled release (unschedule it first), and for a key
 *   or file name the release already has. Audited as `release_build.create`.
 * - `PATCH /{id}/builds/{buildId}`: saves the fields sent; those left out keep their value. 409
 *   `stale_row` when the build changed since the `updatedAt` sent. 409 `conflict` when the key or
 *   file name of a published build would change, since they form its download URL, and for a
 *   build scheduled for deletion. A new file name forgets the build's verified file, whose staged
 *   object is removed: upload it again. Audited as `release_build.update`, with the changed
 *   fields.
 * - `PUT /{id}/builds/order`: puts every build of the release in the order sent. 409 `stale_row`
 *   when the builds sent aren't exactly the release's. Audited as `release_build.update`.
 */
export const builds = createRouter();

// region Rules
/**
 * Works out the builds a release is to gain, with their keys: a single-build project's one
 * build is `SINGLE_BUILD_KEY` unless sent, and holds no more; a multi-build project's need keys.
 *
 * @param existing How many builds the release has.
 * @param inBody Whether the builds came as the body's `builds` array, for the error's path.
 */
export function planNewBuilds(
    inputs: readonly BuildCreateInput[],
    multiBuild: boolean,
    existing: number,
    inBody = false,
): { ok: true; builds: NewBuild[] } | ({ ok: false } & Refusal) {
    if (!multiBuild && existing + inputs.length > 1) {
        return {
            ok: false,
            status: 409,
            reason: 'single_build',
            message: SINGLE_BUILD_MESSAGE,
        };
    }
    const missing = inputs.findIndex((b) => b.buildKey === undefined);
    if (multiBuild && missing !== -1) {
        return {
            ok: false,
            status: 400,
            reason: 'invalid_request',
            message: `${inBody ? `builds.${missing}.` : ''}buildKey: A multi-build project's builds need a key`,
        };
    }
    return {
        ok: true,
        builds: inputs.map((b) => ({
            build_key: b.buildKey ?? SINGLE_BUILD_KEY,
            label: b.label,
            notes: b.notes,
            file_name: b.fileName,
        })),
    };
}

/** Why a release's builds can't change in its state, or `null` when they can. */
export function releaseRefusal(
    release: Pick<ReleaseResponse, 'state'>,
): Refusal | null {
    if (release.state !== 'deleting') return null;
    return {
        status: 409,
        reason: 'deleting',
        message:
            'This release is scheduled for deletion. Restore it before changing it.',
    };
}

/** Why a build can't change at all, or `null` when it can. */
export function buildRefusal(
    build: Pick<ReleaseBuild, 'deleteAfter'>,
): Refusal | null {
    if (build.deleteAfter === null) return null;
    return {
        status: 409,
        reason: 'build_deleting',
        message:
            'This build is scheduled for deletion. Restore it before changing it.',
    };
}

/**
 * Whether a build's key, file name and file are locked: once it's published, or its release is
 * scheduled, they form a download URL and hash that may already be shared.
 */
export function fileLocked(
    release: Pick<ReleaseResponse, 'state'>,
    build: Pick<ReleaseBuild, 'published'>,
): boolean {
    return build.published || release.state === 'scheduled';
}
// endregion

// region Create
type CreateOutcome =
    | { status: 'missing' }
    | { status: 'refused'; refusal: Refusal }
    | { status: 'saved'; release: ReleaseResponse; buildId: string };

builds.post('/:id/builds', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.create');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(buildCreate, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, { id: id.data });

    const details = {
        id: id.data,
        buildKey: body.data.buildKey,
        fileName: body.data.fileName,
    };
    const db = await useAdminDatabase(c);
    let outcome: CreateOutcome;
    try {
        outcome = await transaction(db, async (): Promise<CreateOutcome> => {
            const locked = await lockRelease(db, id.data);
            if (!locked) return { status: 'missing' };
            const refusal = releaseRefusal(locked.release);
            if (refusal) return { status: 'refused', refusal };
            if (locked.release.state === 'scheduled') {
                return {
                    status: 'refused',
                    refusal: {
                        status: 409,
                        reason: 'scheduled',
                        message:
                            'This release is scheduled. Unschedule it to add builds, or add them once it is published.',
                    },
                };
            }

            const plan = planNewBuilds(
                [body.data],
                locked.multiBuild,
                locked.release.builds.length,
            );
            if (!plan.ok) return { status: 'refused', refusal: plan };
            const [buildId] = await insertBuilds(db, id.data, plan.builds);
            await audit.success({
                ...details,
                buildId,
                buildKey: plan.builds[0]!.build_key,
            });
            return {
                status: 'saved',
                release: (await getRelease(db, id.data))!,
                buildId: buildId!,
            };
        });
    } catch (error) {
        const message = buildConflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, details);
    }

    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'refused':
            return refuse(c, audit, outcome.refusal, details);
        case 'saved':
            // A new build is a draft, which the public catalog doesn't show
            return c.json<ReleaseResponse>(outcome.release, 201);
    }
});
// endregion

// region Order
type OrderOutcome =
    | { status: 'missing' }
    | { status: 'stale' }
    | { status: 'refused'; refusal: Refusal }
    | { status: 'saved'; release: ReleaseResponse; changed: boolean };

/** Whether `ids` are exactly the release's builds. */
function sameBuilds(locked: LockedRelease, ids: readonly string[]): boolean {
    const current = new Set(locked.release.builds.map((b) => b.id));
    return ids.length === current.size && ids.every((id) => current.has(id));
}

// Registered before `/:id/builds/:buildId`'s routes, though only PATCH shares the shape
builds.put('/:id/builds/order', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.update');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(buildOrder, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, { id: id.data });

    const { buildIds } = body.data;
    const details = { id: id.data, order: buildIds };
    const db = await useAdminDatabase(c);
    let outcome: OrderOutcome;
    try {
        outcome = await transaction(db, async (): Promise<OrderOutcome> => {
            const locked = await lockRelease(db, id.data);
            if (!locked) return { status: 'missing' };
            const refusal = releaseRefusal(locked.release);
            if (refusal) return { status: 'refused', refusal };
            if (!sameBuilds(locked, buildIds)) return { status: 'stale' };

            const moved = await orderBuilds(db, id.data, buildIds);
            await audit.success({ ...details, moved });
            return moved
                ? {
                      status: 'saved',
                      release: (await getRelease(db, id.data))!,
                      changed: true,
                  }
                : { status: 'saved', release: locked.release, changed: false };
        });
    } catch (error) {
        const message = buildConflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, details);
    }

    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'stale':
            return staleRow(c, audit, details, 'release');
        case 'refused':
            return refuse(c, audit, outcome.refusal, details);
        case 'saved':
            if (outcome.changed && outcome.release.state !== 'draft') {
                await purgeCatalog(c, outcome.release.projectSlug, id.data);
            }
            return c.json<ReleaseResponse>(outcome.release);
    }
});
// endregion

// region Edit
/** A build's editable fields under the names the editor uses. */
function editable(build: ReleaseBuild) {
    return {
        buildKey: build.buildKey,
        label: build.label,
        notes: build.notes,
        fileName: build.fileName,
    };
}

type EditOutcome =
    | { status: 'missing' }
    | { status: 'stale' }
    | { status: 'refused'; refusal: Refusal }
    | {
          status: 'saved';
          release: ReleaseResponse;
          changed: boolean;
          /** The published build's catalog entry changed. */
          purge: boolean;
          /** The staged object a file name change left behind. */
          orphan: string | null;
      };

builds.patch('/:id/builds/:buildId', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.update');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(buildEdit, await readJson(c));
    const details = { id: id.data, buildId: build.data };
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const { updatedAt, ...edit } = body.data;
    const db = await useAdminDatabase(c);
    let outcome: EditOutcome;
    try {
        outcome = await transaction(db, async (): Promise<EditOutcome> => {
            const locked = await lockRelease(db, id.data);
            if (!locked) return { status: 'missing' };
            const found = await getBuild(db, id.data, build.data, updatedAt);
            if (!found) return { status: 'missing' };
            if (!found.current) return { status: 'stale' };
            const refusal =
                releaseRefusal(locked.release) ?? buildRefusal(found.build);
            if (refusal) return { status: 'refused', refusal };

            const before = editable(found.build);
            const after = { ...before };
            if (edit.buildKey !== undefined) after.buildKey = edit.buildKey;
            if (edit.label !== undefined) after.label = edit.label;
            if (edit.notes !== undefined) after.notes = edit.notes;
            if (edit.fileName !== undefined) after.fileName = edit.fileName;

            const renamed = after.fileName !== before.fileName;
            if (
                (renamed || after.buildKey !== before.buildKey) &&
                fileLocked(locked.release, found.build)
            ) {
                return {
                    status: 'refused',
                    refusal: {
                        status: 409,
                        reason: 'locked',
                        message:
                            "This build has been published or scheduled, so its key and file name can't change.",
                    },
                };
            }

            const changed = changedFields(before, after);
            if (Object.keys(changed).length === 0) {
                await audit.success({ ...details, changed });
                return {
                    status: 'saved',
                    release: locked.release,
                    changed: false,
                    purge: false,
                    orphan: null,
                };
            }

            const columns: Partial<BuildColumns> = {};
            if (after.buildKey !== before.buildKey) {
                columns.build_key = after.buildKey;
            }
            if (after.label !== before.label) columns.label = after.label;
            if (after.notes !== before.notes) columns.notes = after.notes;
            if (renamed) columns.file_name = after.fileName;
            const clearUpload = renamed && found.build.uploaded;
            await updateBuild(db, build.data, columns, clearUpload);
            await audit.success({
                ...details,
                changed,
                ...(clearUpload && { fileCleared: true }),
            });
            return {
                status: 'saved',
                release: (await getRelease(db, id.data))!,
                changed: true,
                purge:
                    found.build.published && locked.release.state !== 'draft',
                orphan: clearUpload
                    ? stagingKey(build.data, before.fileName)
                    : null,
            };
        });
    } catch (error) {
        const message = buildConflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, details);
    }

    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'stale':
            return staleRow(c, audit, details, 'build');
        case 'refused':
            return refuse(c, audit, outcome.refusal, details);
        case 'saved':
            if (outcome.orphan) {
                // The row no longer points at it; a failure leaves an unused staging object
                try {
                    await c.env.ASSETS_BUCKET.delete(outcome.orphan);
                } catch (error) {
                    console.error(
                        `Could not remove the staged file ${outcome.orphan}`,
                        error,
                    );
                }
            }
            if (outcome.purge) {
                await purgeCatalog(c, outcome.release.projectSlug, id.data);
            }
            return c.json<ReleaseResponse>(outcome.release);
    }
});
// endregion
