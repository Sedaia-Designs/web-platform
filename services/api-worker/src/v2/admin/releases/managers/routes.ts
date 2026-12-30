// region Imports
import { createRouter } from '~/lib/router.ts';
import { requireElevated, transaction, useAdminDatabase } from '~/v2/admin/lib';
import { releaseAudit } from '../audit';
import { releaseError } from '../errors';
import { conflict, badRequest, notFound, parse } from '../request';
import { managerUsername, projectSlug } from '../schemas';
import type { ReleaseProjectManager } from '../types';
import { guardProject, guardProjectSlug } from './guard';
import {
    addManager,
    findManagerCandidate,
    getManager,
    listManagers,
    projectIdBySlug,
    removeManager,
} from './sql';
// endregion

/**
 * The manager routes under `/v2/admin/releases/projects/{slug}/managers`. A manager is a user
 * who may change the project's releases and listings; root and sudoers always may, so they're
 * listed only when they have a row.
 *
 * - `GET /`: the managers as {@link ReleaseProjectManager}s, by username. Needs manage on the
 *   project.
 * - `PUT /{username}`: makes the user a manager and answers them: 201 when new, 200 when they
 *   already were (nothing changes; the original grant is kept, and the request is still audited
 *   as a success with `created: false`). Needs manage on the project, with a passkey step-up. 404 for an
 *   unknown or disabled user; 409 when it's the caller's own account; 400 for a root or sudoer,
 *   who already manage every project. Audited as `release_project.manager_add`.
 * - `DELETE /{username}`: removes the user and answers the remaining managers. Same guards. 404
 *   for a user who isn't a manager; 409 for the caller's own account. Audited as
 *   `release_project.manager_remove`.
 *
 * 404 `not_found` for a project that doesn't exist.
 */
export const managerRoutes = createRouter();

/** The refusal for a target whose role already manages every project. */
const ALREADY_MANAGES =
    'Root and sudoers already manage every project, so they need no grant.';

// region List
managerRoutes.get('/:slug/managers', async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    if (!slug.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    const projectId = await projectIdBySlug(db, slug.data);
    if (projectId === null) return notFound(c);

    const refused = await guardProject(c, null, projectId);
    if (refused) return refused;

    return c.json<ReleaseProjectManager[]>(await listManagers(db, projectId));
});
// endregion

// region Add
managerRoutes.put('/:slug/managers/:username', requireElevated(), async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    const username = parse(managerUsername, c.req.param('username'));
    if (!slug.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_project.manager_add');
    const refused = await guardProjectSlug(c, audit, slug.data);
    if (refused) return refused;
    if (!username.ok) {
        return badRequest(c, audit, username.message, {
            project: slug.data,
        });
    }
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const projectId = await projectIdBySlug(db, slug.data);
    if (projectId === null) return notFound(c);

    const details = { project: slug.data, username: username.data };
    const target = await findManagerCandidate(db, username.data);
    if (target && target.id !== session.user_id) audit.setSubject(target.id);
    if (!target || target.disabled) {
        await audit.record('failure', {
            reason: target ? 'user_disabled' : 'unknown_user',
            ...details,
        });
        return releaseError(c, 404, 'not_found', 'Unknown user');
    }
    if (target.id === session.user_id) {
        return conflict(
            c,
            audit,
            'self_change',
            "You can't change your own access.",
            details,
        );
    }
    if (target.role !== 'user') {
        return badRequest(c, audit, ALREADY_MANAGES, {
            ...details,
            reason: 'already_manages',
        });
    }

    const created = await transaction(db, async () => {
        const added = await addManager(
            db,
            projectId,
            target.id,
            session.user_id,
        );
        await audit.success({
            ...details,
            userId: target.id,
            created: added,
        });
        return added;
    });
    return c.json<ReleaseProjectManager>(
        (await getManager(db, projectId, target.id))!,
        created ? 201 : 200,
    );
});
// endregion

// region Remove
managerRoutes.delete(
    '/:slug/managers/:username',
    requireElevated(),
    async (c) => {
        const slug = parse(projectSlug, c.req.param('slug'));
        const username = parse(managerUsername, c.req.param('username'));
        if (!slug.ok) return notFound(c);

        const audit = await releaseAudit(c, 'release_project.manager_remove');
        const refused = await guardProjectSlug(c, audit, slug.data);
        if (refused) return refused;
        if (!username.ok) {
            return badRequest(c, audit, username.message, {
                project: slug.data,
            });
        }
        const { session } = c.get('adminSession')!;
        const db = await useAdminDatabase(c);
        const projectId = await projectIdBySlug(db, slug.data);
        if (projectId === null) return notFound(c);

        const details = { project: slug.data, username: username.data };
        const target = await findManagerCandidate(db, username.data);
        if (target && target.id !== session.user_id) {
            audit.setSubject(target.id);
        }
        if (target?.id === session.user_id) {
            return conflict(
                c,
                audit,
                'self_change',
                "You can't change your own access.",
                details,
            );
        }

        const removed = await transaction(db, async () => {
            if (!target || !(await removeManager(db, projectId, target.id))) {
                return false;
            }
            await audit.success({ ...details, userId: target.id });
            return true;
        });
        if (!removed) {
            await audit.record('failure', {
                reason: 'not_manager',
                ...details,
            });
            return releaseError(c, 404, 'not_found', 'Not a manager');
        }
        return c.json<ReleaseProjectManager[]>(
            await listManagers(db, projectId),
        );
    },
);
// endregion
