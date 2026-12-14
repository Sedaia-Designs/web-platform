// region Imports
import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import { transaction, useAdminDatabase } from '~/v2/admin/lib';
import { changedFields, releaseAudit } from './audit';
import { planNewBuilds } from './builds';
import { buildConflictMessage, conflictMessage, releaseError } from './errors';
import { guardProjectSlug, guardRelease } from './managers/guard';
import { checkLabels, diffLabels } from './labels';
import {
    checkListingVersions,
    listingVersionsDiffer,
} from './listing-versions';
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
import {
    labelsBody,
    projectSlug,
    releaseCreate,
    releaseEdit,
    releaseId,
    type ReleaseEditInput,
} from './schemas';
import {
    createRelease,
    getProject,
    insertBuilds,
    getRelease,
    listVersionedListings,
    lockProject,
    lockRelease,
    replaceListingVersions,
    setLabels,
    touchRelease,
    updateRelease,
    type LockedRelease,
    type ReleaseColumns,
} from './sql';
import type { ReleaseListingVersion, ReleaseResponse } from './types';
import { normalizeVersion } from './versions';
// endregion

/**
 * The release routes under `/v2/admin/releases`. Every write needs manage on the release's
 * project (403 `Forbidden` otherwise; see managers/guard.ts). Each write answers the release as
 * stored, as a {@link ReleaseResponse}, and a change to a published or scheduled release purges
 * its project's public catalog.
 *
 * - `POST /projects/{slug}/releases`: creates a draft release on one of the project's branches,
 *   with its changelog, notes and any builds (without files), and answers 201. The version may
 *   carry the branch's prefix (`R7.4.1`), which is dropped; another branch's prefix, or a version
 *   that isn't semver, is refused (400). 409 when the branch already has the version, and for
 *   more than one build in a single-build project, whose build's key may be left out. Any
 *   `listingVersions` (see below) are recorded. Audited as `release.create`, with the builds' keys.
 * - `GET /{id}`: one release
 * - `PATCH /{id}`: saves the fields sent (see `releaseEdit`); those left out keep their value. 409
 *   `stale_row` when it changed since the `updatedAt` sent. 409 `conflict` when it's scheduled
 *   for deletion, when the branch or version of a published or scheduled release would change,
 *   since they form its download URLs, when `hidden` would change before it's published, or when
 *   the branch already has the version. Audited as `release.update`, with the changed fields, and
 *   the lengths and added or removed headings of a changed changelog or notes.
 *
 * Create and `PATCH` also take `listingVersions`: `{ listingId, version }[]`, the release's
 * version of each listing of its project that has versions set on each release. They replace the
 * release's versions of such listings (a blank version, or leaving the listing out, removes it);
 * those of listings whose switch is off are kept. Left out on `PATCH`, they stay. Refused (400) for
 * a listing of another project or without the switch, one listing twice, and a version that
 * isn't semver for a listing whose scheme is `semver`; checked under the project's lock, so a
 * listing edit can't race them. A change bumps the release's row version and is audited with the
 * changed fields as `listingVersions`.
 * - `PUT /{id}/labels`: gives the release exactly the labels sent. Latest and Recommended move
 *   from the release holding them, in the same transaction. 400 for Latest with Deprecated; 409
 *   for any label on a draft or on a release scheduled for deletion. Audited as
 *   `release_label.set`, with the labels added and removed and where each moved one came from.
 */
export const release = createRouter();

// region Read
release.get('/:id', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    const found = await getRelease(db, id.data);
    if (!found) return notFound(c);
    return c.json<ReleaseResponse>(found);
});
// endregion

// region Create
type CreateOutcome =
    | { status: 'missing' }
    | { status: 'refused'; message: string }
    | { status: 'created'; release: ReleaseResponse };

release.post('/projects/:slug/releases', async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    if (!slug.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release.create');
    const refused = await guardProjectSlug(c, audit, slug.data);
    if (refused) return refused;
    const body = parse(releaseCreate, await readJson(c));
    if (!body.ok) {
        return badRequest(c, audit, body.message, { project: slug.data });
    }

    const db = await useAdminDatabase(c);
    const project = await getProject(db, slug.data);
    if (!project) return notFound(c);

    const { branchKey, requires, builds, listingVersions, ...fields } =
        body.data;
    const details = { project: slug.data, branch: branchKey };
    const plan = planNewBuilds(builds, project.multiBuild, 0, true);
    if (!plan.ok) return refuse(c, audit, plan, details);
    const branch = project.branches.find((b) => b.key === branchKey);
    if (!branch) {
        return badRequest(
            c,
            audit,
            `branchKey: No branch is named ${branchKey}`,
            details,
        );
    }
    const version = normalizeVersion(fields.version, branch.prefix);
    if (!version.ok) {
        return badRequest(c, audit, `version: ${version.message}`, details);
    }

    let outcome: CreateOutcome;
    try {
        outcome = await transaction(db, async (): Promise<CreateOutcome> => {
            let versions: ReleaseListingVersion[] = [];
            if (listingVersions !== undefined) {
                const locked = await lockProject(
                    db,
                    slug.data,
                    project.updatedAt,
                );
                if (!locked) return { status: 'missing' };
                const checked = checkListingVersions(
                    listingVersions,
                    await listVersionedListings(db, locked.project.id),
                );
                if (!checked.ok) {
                    return { status: 'refused', message: checked.message };
                }
                versions = checked.versions;
            }
            const id = await createRelease(db, project.id, {
                branch_key: branchKey,
                version: version.version,
                product_name: fields.productName,
                requires_version: requires?.version ?? null,
                requires_version_basis: requires?.basis ?? null,
                license_name: fields.license,
                changelog_md: fields.changelog,
                notes_md: fields.notes,
            });
            await insertBuilds(db, id, plan.builds);
            if (versions.length > 0) {
                await replaceListingVersions(
                    db,
                    { id, projectId: project.id },
                    versions,
                );
            }
            await audit.success({
                id,
                ...details,
                version: version.version,
                builds: plan.builds.map((b) => b.build_key),
                ...(versions.length > 0 && { listingVersions: versions }),
            });
            return { status: 'created', release: (await getRelease(db, id))! };
        });
    } catch (error) {
        const message = buildConflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, {
            ...details,
            version: version.version,
        });
    }
    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'refused':
            return badRequest(c, audit, outcome.message, details);
        case 'created':
            return c.json<ReleaseResponse>(outcome.release, 201);
    }
});
// endregion

// region Edit
/** A release's editable fields under the names the editor uses, for comparing and auditing. */
function editable(release: ReleaseResponse) {
    return {
        branchKey: release.branchKey,
        version: release.version,
        productName: release.productName,
        requires:
            release.requiresVersion === null
                ? null
                : {
                      version: release.requiresVersion,
                      basis: release.requiresVersionBasis!,
                  },
        license: release.license,
        changelog: release.changelog,
        notes: release.notes,
        hidden: release.hidden,
    };
}

type Editable = ReturnType<typeof editable>;

type EditPlan =
    | { ok: true; after: Editable }
    | { ok: false; status: 400 | 409; reason: string; message: string };

/**
 * Works out a release's fields after an edit and checks what its state allows: the branch and
 * version change only on a draft, and `hidden` only once published.
 */
export function planEdit(
    locked: Pick<LockedRelease, 'release' | 'branches'>,
    edit: Omit<ReleaseEditInput, 'updatedAt'>,
): EditPlan {
    const { release } = locked;
    const before = editable(release);
    const after: Editable = { ...before };

    const branchKey = edit.branchKey ?? release.branchKey;
    const branch = locked.branches.find((b) => b.key === branchKey);
    if (!branch) {
        return {
            ok: false,
            status: 400,
            reason: 'invalid_request',
            message: `branchKey: No branch is named ${branchKey}`,
        };
    }
    after.branchKey = branchKey;
    if (edit.version !== undefined) {
        const version = normalizeVersion(edit.version, branch.prefix);
        if (!version.ok) {
            return {
                ok: false,
                status: 400,
                reason: 'invalid_request',
                message: `version: ${version.message}`,
            };
        }
        after.version = version.version;
    }
    if (
        release.state !== 'draft' &&
        (after.branchKey !== before.branchKey ||
            after.version !== before.version)
    ) {
        return {
            ok: false,
            status: 409,
            reason: 'locked',
            message:
                "This release has been published or scheduled, so its branch and version can't change.",
        };
    }

    if (edit.hidden !== undefined && edit.hidden !== before.hidden) {
        if (release.state === 'draft' || release.state === 'scheduled') {
            return {
                ok: false,
                status: 409,
                reason: 'not_published',
                message: 'Only a published release can be hidden.',
            };
        }
        after.hidden = edit.hidden;
    }

    if (edit.productName !== undefined) after.productName = edit.productName;
    if (edit.requires !== undefined) after.requires = edit.requires;
    if (edit.license !== undefined) after.license = edit.license;
    if (edit.changelog !== undefined) after.changelog = edit.changelog;
    if (edit.notes !== undefined) after.notes = edit.notes;
    return { ok: true, after };
}

/** The columns that differ between two versions of a release's fields. */
function changedColumns(
    before: Editable,
    after: Editable,
): Partial<ReleaseColumns> {
    const all: ReleaseColumns = {
        branch_key: after.branchKey,
        version: after.version,
        product_name: after.productName,
        requires_version: after.requires?.version ?? null,
        requires_version_basis: after.requires?.basis ?? null,
        license_name: after.license,
        changelog_md: after.changelog,
        notes_md: after.notes,
        hidden: after.hidden,
    };
    const old: ReleaseColumns = {
        branch_key: before.branchKey,
        version: before.version,
        product_name: before.productName,
        requires_version: before.requires?.version ?? null,
        requires_version_basis: before.requires?.basis ?? null,
        license_name: before.license,
        changelog_md: before.changelog,
        notes_md: before.notes,
        hidden: before.hidden,
    };
    return Object.fromEntries(
        Object.entries(all).filter(
            ([name, value]) => old[name as keyof ReleaseColumns] !== value,
        ),
    );
}

type EditOutcome =
    | { status: 'missing' }
    | { status: 'stale' }
    | { status: 'deleting' }
    | Extract<EditPlan, { ok: false }>
    | { status: 'saved'; release: ReleaseResponse; changed: boolean };

/** The refusal of a listing versions check, in the shape of a refused edit plan. */
function invalidVersions(message: string): Extract<EditPlan, { ok: false }> {
    return { ok: false, status: 400, reason: 'invalid_request', message };
}

release.patch('/:id', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release.update');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(releaseEdit, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, { id: id.data });

    const { updatedAt, listingVersions, ...edit } = body.data;
    const db = await useAdminDatabase(c);
    let outcome: EditOutcome;
    try {
        outcome = await transaction(db, async (): Promise<EditOutcome> => {
            const locked = await lockRelease(db, id.data, updatedAt);
            if (!locked) return { status: 'missing' };
            if (!locked.current) return { status: 'stale' };
            if (locked.release.state === 'deleting') {
                return { status: 'deleting' };
            }

            const plan = planEdit(locked, edit);
            if (!plan.ok) return plan;

            // The project's lock keeps a listing edit from changing what the versions are checked
            // against; its row version isn't compared
            let versions: ReleaseListingVersion[] | null = null;
            let versionChange: { old: unknown; new: unknown } | null = null;
            if (listingVersions !== undefined) {
                const project = await lockProject(
                    db,
                    locked.release.projectSlug,
                    locked.release.updatedAt,
                );
                if (!project) return { status: 'missing' };
                const listings = await listVersionedListings(
                    db,
                    project.project.id,
                );
                const checked = checkListingVersions(listingVersions, listings);
                if (!checked.ok) return invalidVersions(checked.message);
                // Versions of listings that are switched off are kept, so they aren't compared
                const switchedOn = new Set(
                    listings
                        .filter((l) => l.perReleaseVersions)
                        .map((l) => l.id),
                );
                const old = locked.release.listingVersions.filter((v) =>
                    switchedOn.has(v.listingId),
                );
                if (listingVersionsDiffer(old, checked.versions)) {
                    versions = checked.versions;
                    versionChange = { old, new: checked.versions };
                }
            }

            const before = editable(locked.release);
            const columns = changedColumns(before, plan.after);
            if (Object.keys(columns).length === 0 && versions === null) {
                await audit.success({ id: id.data, changed: {} });
                return {
                    status: 'saved',
                    release: locked.release,
                    changed: false,
                };
            }
            if (Object.keys(columns).length > 0) {
                await updateRelease(db, id.data, columns);
            }
            if (versions !== null) {
                await replaceListingVersions(
                    db,
                    { id: id.data, projectId: locked.projectId },
                    versions,
                );
                // The release row itself may not have changed
                await touchRelease(db, id.data);
            }
            await audit.success({
                id: id.data,
                changed: {
                    ...changedFields(before, plan.after, [
                        'changelog',
                        'notes',
                    ]),
                    ...(versionChange && { listingVersions: versionChange }),
                },
            });
            return {
                status: 'saved',
                release: (await getRelease(db, id.data))!,
                changed: true,
            };
        });
    } catch (error) {
        const message = conflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, { id: id.data });
    }

    if ('ok' in outcome) {
        if (outcome.status === 400) {
            return badRequest(c, audit, outcome.message, { id: id.data });
        }
        return conflict(c, audit, outcome.reason, outcome.message, {
            id: id.data,
        });
    }
    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'stale':
            return staleRow(c, audit, { id: id.data }, 'release');
        case 'deleting':
            return deletingConflict(c, audit, id.data);
        case 'saved':
            if (outcome.changed && outcome.release.state !== 'draft') {
                await purgeCatalog(c, outcome.release.projectSlug, id.data);
            }
            return c.json<ReleaseResponse>(outcome.release);
    }
});

/** The 409 for a change to a release scheduled for deletion. */
function deletingConflict(
    c: Parameters<typeof conflict>[0],
    audit: Parameters<typeof conflict>[1],
    id: string,
) {
    return conflict(
        c,
        audit,
        'deleting',
        'This release is scheduled for deletion. Restore it before changing it.',
        { id },
    );
}
// endregion

// region Labels
type LabelOutcome =
    | { status: 'missing' }
    | { status: 'refused'; reason: string; message: string }
    | {
          status: 'saved';
          release: ReleaseResponse;
          changed: boolean;
      };

release.put('/:id/labels', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_label.set');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(labelsBody, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, { id: id.data });

    const labels: ReleaseStatusLabel[] = body.data.labels;
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const outcome = await transaction(db, async (): Promise<LabelOutcome> => {
        const locked = await lockRelease(db, id.data);
        if (!locked) return { status: 'missing' };

        const check = checkLabels(labels, locked.release.state);
        if (!check.ok) return { status: 'refused', ...check };

        const { added, removed } = diffLabels(locked.release.labels, labels);
        if (added.length === 0 && removed.length === 0) {
            await audit.success({ id: id.data, added, removed });
            return { status: 'saved', release: locked.release, changed: false };
        }
        const movedFrom = await setLabels(
            db,
            {
                id: id.data,
                projectId: locked.projectId,
                branchKey: locked.release.branchKey,
            },
            labels,
            session.user_id,
        );
        await audit.success({ id: id.data, added, removed, movedFrom });
        return {
            status: 'saved',
            release: (await getRelease(db, id.data))!,
            changed: true,
        };
    });

    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'refused':
            if (outcome.reason === 'latest_deprecated') {
                return badRequest(c, audit, outcome.message, {
                    id: id.data,
                    labels,
                });
            }
            await audit.record('failure', {
                reason: outcome.reason,
                id: id.data,
                labels,
            });
            return releaseError(c, 409, 'conflict', outcome.message);
        case 'saved':
            if (outcome.changed) {
                await purgeCatalog(c, outcome.release.projectSlug, id.data);
            }
            return c.json<ReleaseResponse>(outcome.release);
    }
});
// endregion
