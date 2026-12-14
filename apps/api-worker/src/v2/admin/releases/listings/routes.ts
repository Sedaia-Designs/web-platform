// region Imports
import {
    isMarketplacePlatform,
    marketplacePlatforms,
    marketplacePlatformSummaries,
    parseListingFields,
} from '@sedaia/lib';
import { createRouter } from '~/lib/router.ts';
import { requireRole, transaction, useAdminDatabase } from '~/v2/admin/lib';
import { changedFields, releaseAudit } from '../audit';
import { listingConflictMessage } from '../errors';
import {
    badRequest,
    conflict,
    notFound,
    parse,
    purgeListingsCatalog,
    readJson,
    staleRow,
    unprocessable,
} from '../request';
import {
    listingCreate,
    listingEdit,
    listingId,
    listingOrder,
    projectSlug,
} from '../schemas';
import { getProject, lockProject } from '../sql';
import type {
    ReleaseErrorCode,
    ReleaseListingDetail,
    ReleaseListingResponse,
} from '../types';
import type { ListingSyncReason } from './fetch';
import {
    checkListingFields,
    listingSaveFor,
    pageUrlFromFields,
    type FieldsCheck,
} from './save';
import {
    deleteListing,
    getListing,
    insertListing,
    listListings,
    lockListing,
    orderListings,
    updateListing,
    writeSyncFailure,
    writeSyncSuccess,
} from './sql';
import { syncListings } from './sync';
// endregion

/**
 * A project's marketplace listings, under `/v2/admin/releases`. See
 * .scratchbook/archive/marketplace-listings-plan.md. Reads need a session; every write needs a
 * sudoer. Each answers the project's listings in display order as
 * {@link ReleaseListingDetail}s; 404 for an unknown project or listing.
 *
 * - `GET /platforms`: the registry's platforms, with the field specs that drive the panel form
 * - `GET /projects/{slug}/listings`
 * - `POST /projects/{slug}/listings`: `{ platform, fields }`, answered 201. The platform is
 *   synced first, outside the transaction; 400 for fields the registry refuses or branches the
 *   project doesn't have, 422 `listing_not_found`, `unknown_channels` or `xml_id_mismatch` when
 *   the sync says so (nothing saved), 409 when the platform and identity are already listed.
 *   Any other sync failure saves the listing with state `error`, which the cron retries.
 *   Audited as `release_listing.create`.
 * - `PATCH /projects/{slug}/listings/{id}`: `{ updatedAt, fields?, hidden?, perReleaseVersions?,
 *   versionScheme? }`. Fields that differ from the stored ones are checked and synced as for a
 *   create; the other changes alone fetch nothing. `perReleaseVersions` makes each release record
 *   its own version of the listing, and `versionScheme` (`semver` or `free`) says what those
 *   versions must look like on their next write, leaving the recorded ones as they are. A
 *   `perReleaseVersions` change purges the public catalog when the listing is shown in it; a
 *   `versionScheme` change doesn't. 409 `stale_row` when the listing changed since `updatedAt`. Audited as
 *   `release_listing.update`.
 * - `PUT /projects/{slug}/listings/order`: `{ listingIds }`, which must be exactly the project's
 *   listings (409 `stale_row` otherwise). Audited as `release_listing.update`.
 * - `POST /projects/{slug}/listings/{id}/sync`: Check now. Answers 200 whether the sync worked,
 *   failed (recorded on the listing) or lost to an edit meanwhile. Audited as
 *   `release_listing.sync`.
 * - `DELETE /projects/{slug}/listings/{id}`: audited as `release_listing.delete`.
 *
 * A write that changes what the public catalog shows purges its `catalog-releases-<slug>` tag.
 */
export const listingRoutes = createRouter();

/** Id of a listing not stored yet, for its save's sync. */
const NEW_LISTING_ID = 'new';

/** Sync failures a save refuses with 422, by the error code. */
const REFUSED_SYNC: Partial<Record<ListingSyncReason, ReleaseErrorCode>> = {
    not_found: 'listing_not_found',
    unknown_channels: 'unknown_channels',
    xml_id_mismatch: 'xml_id_mismatch',
};

/** Adds each listing's platform name and domain from the registry. */
function withNames(listings: ReleaseListingResponse[]): ReleaseListingDetail[] {
    return listings.map((listing) => {
        const platform = isMarketplacePlatform(listing.platform)
            ? marketplacePlatforms[listing.platform]
            : null;
        return {
            ...listing,
            name: platform?.name ?? null,
            domain: platform?.domain ?? null,
        };
    });
}

/** Whether the public catalog shows a listing with this state. */
function shown(state: string | null, hidden: boolean): boolean {
    return state !== null && !hidden;
}

/** The fields as the registry parses them, for comparing a save with what's stored. */
function normalizedFields(platform: string, fields: unknown): string | null {
    const parsed = parseListingFields(platform, fields);
    return parsed.success ? JSON.stringify(parsed.listing.fields) : null;
}

// region Reads
listingRoutes.get('/platforms', (c) => c.json(marketplacePlatformSummaries()));

listingRoutes.get('/projects/:slug/listings', async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    if (!slug.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    const project = await getProject(db, slug.data);
    if (!project) return notFound(c);

    return c.json<ReleaseListingDetail[]>(
        withNames(await listListings(db, project.id)),
    );
});
// endregion

// region Create
type CreateOutcome =
    | { status: 'missing' }
    | { status: 'unknown_branches'; message: string }
    | { status: 'saved'; shown: boolean };

listingRoutes.post(
    '/projects/:slug/listings',
    requireRole('sudoer'),
    async (c) => {
        const slug = parse(projectSlug, c.req.param('slug'));
        if (!slug.ok) return notFound(c);

        const audit = await releaseAudit(c, 'release_listing.create');
        const body = parse(listingCreate, await readJson(c));
        const details = { project: slug.data };
        if (!body.ok) return badRequest(c, audit, body.message, details);

        const db = await useAdminDatabase(c);
        const project = await getProject(db, slug.data);
        if (!project) return notFound(c);

        const branchKeys = project.branches.map((branch) => branch.key);
        const checked = checkListingFields(
            body.data.platform,
            body.data.fields,
            branchKeys,
        );
        const withPlatform = { ...details, platform: body.data.platform };
        if (!checked.ok) {
            return badRequest(c, audit, checked.message, {
                ...withPlatform,
                reason: checked.reason,
            });
        }

        // Fetched before the transaction opens, which must not wait on a platform
        const result = (
            await syncListings([
                {
                    id: NEW_LISTING_ID,
                    platform: checked.listing.platform,
                    fields: checked.listing.fields,
                    branchKeys,
                },
            ])
        ).get(NEW_LISTING_ID)!;
        const refused = result.ok ? undefined : REFUSED_SYNC[result.reason];
        if (!result.ok && refused) {
            return unprocessable(c, audit, refused, result.message, {
                ...withPlatform,
                identity: checked.identity,
            });
        }
        const save = listingSaveFor(checked.listing, checked.identity, result);

        let outcome: CreateOutcome;
        try {
            outcome = await transaction(
                db,
                async (): Promise<CreateOutcome> => {
                    const locked = await lockProject(
                        db,
                        slug.data,
                        project.updatedAt,
                    );
                    if (!locked) return { status: 'missing' };
                    const recheck = checkListingFields(
                        checked.listing.platform,
                        checked.listing.fields,
                        locked.project.branches.map((branch) => branch.key),
                    );
                    if (!recheck.ok) {
                        return {
                            status: 'unknown_branches',
                            message: recheck.message,
                        };
                    }
                    const id = await insertListing(db, locked.project.id, {
                        platform: checked.listing.platform,
                        ...save,
                    });
                    await audit.success({
                        ...withPlatform,
                        id,
                        identity: save.identity,
                        state: save.state,
                    });
                    return { status: 'saved', shown: shown(save.state, false) };
                },
            );
        } catch (error) {
            const message = listingConflictMessage(error);
            if (!message) throw error;
            return conflict(c, audit, 'conflict', message, {
                ...withPlatform,
                identity: checked.identity,
            });
        }

        switch (outcome.status) {
            case 'missing':
                return notFound(c);
            case 'unknown_branches':
                return badRequest(c, audit, outcome.message, {
                    ...withPlatform,
                    reason: 'unknown_branches',
                });
            case 'saved':
                if (outcome.shown) {
                    await purgeListingsCatalog(c, slug.data, details);
                }
                return c.json<ReleaseListingDetail[]>(
                    withNames(await listListings(db, project.id)),
                    201,
                );
        }
    },
);
// endregion

// region Order
type OrderOutcome =
    | { status: 'missing' }
    | { status: 'stale' }
    | { status: 'saved'; purge: boolean };

// Registered before the `/:id` routes, which PUT doesn't share
listingRoutes.put(
    '/projects/:slug/listings/order',
    requireRole('sudoer'),
    async (c) => {
        const slug = parse(projectSlug, c.req.param('slug'));
        if (!slug.ok) return notFound(c);

        const audit = await releaseAudit(c, 'release_listing.update');
        const body = parse(listingOrder, await readJson(c));
        const details = { project: slug.data };
        if (!body.ok) return badRequest(c, audit, body.message, details);

        const { listingIds } = body.data;
        const db = await useAdminDatabase(c);
        const project = await getProject(db, slug.data);
        if (!project) return notFound(c);

        const auditDetails = { ...details, order: listingIds };
        const outcome = await transaction(
            db,
            async (): Promise<OrderOutcome> => {
                const locked = await lockProject(
                    db,
                    slug.data,
                    project.updatedAt,
                );
                if (!locked) return { status: 'missing' };
                const current = await listListings(db, locked.project.id);
                const ids = new Set(current.map((listing) => listing.id));
                if (
                    listingIds.length !== ids.size ||
                    !listingIds.every((id) => ids.has(id))
                ) {
                    return { status: 'stale' };
                }
                const moved = await orderListings(
                    db,
                    locked.project.id,
                    listingIds,
                );
                await audit.success({ ...auditDetails, moved });
                return {
                    status: 'saved',
                    purge:
                        moved && current.some((l) => shown(l.state, l.hidden)),
                };
            },
        );

        switch (outcome.status) {
            case 'missing':
                return notFound(c);
            case 'stale':
                return staleRow(c, audit, auditDetails, 'listing');
            case 'saved':
                if (outcome.purge) {
                    await purgeListingsCatalog(c, slug.data, details);
                }
                return c.json<ReleaseListingDetail[]>(
                    withNames(await listListings(db, project.id)),
                );
        }
    },
);
// endregion

// region Edit
type EditOutcome =
    | { status: 'missing' }
    | { status: 'stale' }
    | { status: 'unknown_branches'; message: string }
    | { status: 'saved'; purge: boolean };

listingRoutes.patch(
    '/projects/:slug/listings/:id',
    requireRole('sudoer'),
    async (c) => {
        const slug = parse(projectSlug, c.req.param('slug'));
        const id = parse(listingId, c.req.param('id'));
        if (!slug.ok || !id.ok) return notFound(c);

        const audit = await releaseAudit(c, 'release_listing.update');
        const body = parse(listingEdit, await readJson(c));
        const details = { project: slug.data, id: id.data };
        if (!body.ok) return badRequest(c, audit, body.message, details);

        const { updatedAt, fields, hidden, perReleaseVersions, versionScheme } =
            body.data;
        const db = await useAdminDatabase(c);
        const project = await getProject(db, slug.data);
        if (!project) return notFound(c);
        const found = await getListing(db, project.id, id.data);
        if (!found) return notFound(c);
        const { platform } = found.listing;

        // Milliseconds are enough to tell a stale copy early; the locked check below decides
        if (
            new Date(updatedAt).getTime() !==
            new Date(found.listing.updatedAt).getTime()
        ) {
            return staleRow(c, audit, details, 'listing');
        }

        let checked: Extract<FieldsCheck, { ok: true }> | null = null;
        let save: ReturnType<typeof listingSaveFor> | null = null;
        const branchKeys = project.branches.map((branch) => branch.key);
        if (fields !== undefined) {
            const check = checkListingFields(platform, fields, branchKeys);
            if (!check.ok) {
                return badRequest(c, audit, check.message, {
                    ...details,
                    platform,
                    reason: check.reason,
                });
            }
            checked = check;
            const stored = normalizedFields(platform, found.listing.fields);
            if (stored !== JSON.stringify(check.listing.fields)) {
                const result = (
                    await syncListings([
                        {
                            id: id.data,
                            platform,
                            fields: check.listing.fields,
                            branchKeys,
                        },
                    ])
                ).get(id.data)!;
                const refused = result.ok
                    ? undefined
                    : REFUSED_SYNC[result.reason];
                if (!result.ok && refused) {
                    return unprocessable(c, audit, refused, result.message, {
                        ...details,
                        platform,
                        identity: check.identity,
                    });
                }
                save = listingSaveFor(check.listing, check.identity, result);
            }
        }

        let outcome: EditOutcome;
        try {
            outcome = await transaction(db, async (): Promise<EditOutcome> => {
                const lockedProject = await lockProject(
                    db,
                    slug.data,
                    project.updatedAt,
                );
                if (!lockedProject) return { status: 'missing' };
                if (checked && save) {
                    const recheck = checkListingFields(
                        platform,
                        checked.listing.fields,
                        lockedProject.project.branches.map((b) => b.key),
                    );
                    if (!recheck.ok) {
                        return {
                            status: 'unknown_branches',
                            message: recheck.message,
                        };
                    }
                }
                const locked = await lockListing(
                    db,
                    lockedProject.project.id,
                    id.data,
                    updatedAt,
                );
                if (!locked) return { status: 'missing' };
                if (!locked.current) return { status: 'stale' };

                const before = locked.listing;
                const newHidden =
                    hidden !== undefined && hidden !== before.hidden
                        ? hidden
                        : undefined;
                const newSwitch =
                    perReleaseVersions !== undefined &&
                    perReleaseVersions !== before.perReleaseVersions
                        ? perReleaseVersions
                        : undefined;
                const newScheme =
                    versionScheme !== undefined &&
                    versionScheme !== before.versionScheme
                        ? versionScheme
                        : undefined;
                const changed = changedFields(
                    {
                        fields: before.fields,
                        hidden: before.hidden,
                        perReleaseVersions: before.perReleaseVersions,
                        versionScheme: before.versionScheme,
                    },
                    {
                        fields: save?.fields ?? before.fields,
                        hidden: newHidden ?? before.hidden,
                        perReleaseVersions:
                            newSwitch ?? before.perReleaseVersions,
                        versionScheme: newScheme ?? before.versionScheme,
                    },
                );
                if (
                    save ||
                    newHidden !== undefined ||
                    newSwitch !== undefined ||
                    newScheme !== undefined
                ) {
                    await updateListing(db, id.data, {
                        ...(save && { save }),
                        ...(newHidden !== undefined && { hidden: newHidden }),
                        ...(newSwitch !== undefined && {
                            perReleaseVersions: newSwitch,
                        }),
                        ...(newScheme !== undefined && {
                            versionScheme: newScheme,
                        }),
                    });
                }
                await audit.success({
                    ...details,
                    platform,
                    identity: save?.identity ?? before.identity,
                    changed,
                    ...(save && { state: save.state }),
                });
                const wasShown = shown(before.state, before.hidden);
                const isShown = shown(
                    save ? save.state : before.state,
                    newHidden ?? before.hidden,
                );
                // The switch changes which listing versions the catalog shows; the scheme doesn't
                return {
                    status: 'saved',
                    purge:
                        ((save !== null || newHidden !== undefined) &&
                            (wasShown || isShown)) ||
                        (newSwitch !== undefined && isShown),
                };
            });
        } catch (error) {
            const message = listingConflictMessage(error);
            if (!message) throw error;
            return conflict(c, audit, 'conflict', message, details);
        }

        switch (outcome.status) {
            case 'missing':
                return notFound(c);
            case 'stale':
                return staleRow(c, audit, details, 'listing');
            case 'unknown_branches':
                return badRequest(c, audit, outcome.message, {
                    ...details,
                    platform,
                    reason: 'unknown_branches',
                });
            case 'saved':
                if (outcome.purge) {
                    await purgeListingsCatalog(c, slug.data, details);
                }
                return c.json<ReleaseListingDetail[]>(
                    withNames(await listListings(db, project.id)),
                );
        }
    },
);
// endregion

// region Check now
listingRoutes.post(
    '/projects/:slug/listings/:id/sync',
    requireRole('sudoer'),
    async (c) => {
        const slug = parse(projectSlug, c.req.param('slug'));
        const id = parse(listingId, c.req.param('id'));
        if (!slug.ok || !id.ok) return notFound(c);

        const audit = await releaseAudit(c, 'release_listing.sync');
        const db = await useAdminDatabase(c);
        const project = await getProject(db, slug.data);
        if (!project) return notFound(c);
        const found = await getListing(db, project.id, id.data);
        if (!found) return notFound(c);

        const { listing } = found;
        const details = {
            id: id.data,
            project: slug.data,
            platform: listing.platform,
            identity: listing.identity,
        };
        const result = (
            await syncListings([
                {
                    id: id.data,
                    platform: listing.platform,
                    fields: listing.fields,
                    branchKeys: project.branches.map((branch) => branch.key),
                },
            ])
        ).get(id.data)!;

        const target = { id: id.data, updatedAt: found.updatedAt };
        const write = result.ok
            ? await writeSyncSuccess(db, target, result)
            : await writeSyncFailure(db, target, {
                  message: result.message,
                  state: result.reason === 'not_found' ? 'missing' : 'error',
                  pageUrl: pageUrlFromFields(listing.platform, listing.fields),
              });
        // Edited meanwhile: its own save synced it, so nothing was written
        const superseded = write === null ? { superseded: true } : {};

        if (result.ok) {
            await audit.record('success', {
                ...details,
                changed: write?.snapshotChanged ?? false,
                state: result.state,
                ...superseded,
            });
        } else {
            await audit.record('failure', {
                ...details,
                reason: result.reason,
                message: result.message,
                ...superseded,
            });
        }
        if (write?.catalogChanged) {
            await purgeListingsCatalog(c, slug.data, { id: id.data });
        }
        return c.json<ReleaseListingDetail[]>(
            withNames(await listListings(db, project.id)),
        );
    },
);
// endregion

// region Delete
listingRoutes.delete(
    '/projects/:slug/listings/:id',
    requireRole('sudoer'),
    async (c) => {
        const slug = parse(projectSlug, c.req.param('slug'));
        const id = parse(listingId, c.req.param('id'));
        if (!slug.ok || !id.ok) return notFound(c);

        const audit = await releaseAudit(c, 'release_listing.delete');
        const db = await useAdminDatabase(c);
        const project = await getProject(db, slug.data);
        if (!project) return notFound(c);
        const found = await getListing(db, project.id, id.data);

        const wasShown = await transaction(db, async () => {
            const removed = await deleteListing(db, project.id, id.data);
            if (removed === null) return null;
            await audit.success({
                id: id.data,
                project: slug.data,
                platform: found?.listing.platform,
                identity: found?.listing.identity,
            });
            return removed;
        });
        if (wasShown === null) return notFound(c);

        if (wasShown) {
            await purgeListingsCatalog(c, slug.data, { id: id.data });
        }
        return c.json<ReleaseListingDetail[]>(
            withNames(await listListings(db, project.id)),
        );
    },
);
// endregion
