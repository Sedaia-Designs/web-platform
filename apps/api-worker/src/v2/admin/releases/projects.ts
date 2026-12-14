// region Imports
import { createRouter } from '~/lib/router.ts';
import {
    consumeDanger,
    InvalidAttempt,
    requireRole,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { changedFields, releaseAudit } from './audit';
import { conflictMessage } from './errors';
import { mappedBranchKeys } from './listings/sql';
import { guardProjectSlug, withCanManage } from './managers/guard';
import { keyRoutes } from './keys/routes';
import { managerRoutes } from './managers/routes';
import {
    badRequest,
    conflict,
    notFound,
    parse,
    readJson,
    staleRow,
} from './request';
import {
    projectCreate,
    projectEdit,
    projectSlug,
    type ProjectInput,
} from './schemas';
import {
    createProject,
    getProject,
    listProjects,
    listReleases,
    lockProject,
    updateProject,
} from './sql';
import type {
    ReleaseBranch,
    ReleaseProject,
    ReleaseProjectData,
    ReleaseProjectResponse,
    ReleaseSummary,
} from './types';
// endregion

/**
 * The project routes under `/v2/admin/releases/projects`:
 *
 * - `GET /`: every project with its branches, each with its Latest release and its draft and
 *   scheduled counts, as {@link ReleaseProjectResponse}s. Each carries `canManage` for the
 *   session: true for root and sudoers, otherwise whether the user manages the project.
 * - `POST /`: creates a project with its branches and answers 201 with it. Sudoers only. 409
 *   when another project has the slug or CDN folder. Audited as `release_project.create`.
 * - `PATCH /{slug}`: saves every setting and the branches (in display order; branches left out
 *   are removed) and answers the project. Needs manage on the project (404 for an unknown
 *   one first). 409 `stale_row` when it changed since the
 *   `updatedAt` sent; 409 `conflict` when a release has been published and the slug, CDN folder,
 *   version folders or a branch's key or prefix would change, since they form download URLs, or
 *   when a removed branch has releases or is mapped to a channel by a JetBrains Marketplace
 *   listing. A change to the CDN folder, version folders or a branch prefix needs a password
 *   confirmation (403 `Confirmation required`, as `requireDangerConfirmed`). Audited as `release_project.update`, with the changed fields.
 * - `GET /{slug}/releases`: the project's releases as {@link ReleaseSummary}s
 * - `GET`, `PUT /{username}` and `DELETE /{username}` under `/{slug}/managers`: who may change
 *   the project's releases and listings (managers/routes.ts). Release and listing writes need
 *   manage on the project, checked by managers/guard.ts; creating projects stays sudoer-only;
 *   editing one needs manage.
 */
export const projects = createRouter();

// region Reads
projects.get('/', async (c) => {
    const db = await useAdminDatabase(c);
    const { session } = c.get('adminSession')!;
    return c.json<ReleaseProjectResponse[]>(
        await withCanManage(db, session, await listProjects(db)),
    );
});

projects.get('/:slug/releases', async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    if (!slug.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    const project = await getProject(db, slug.data);
    if (!project) return notFound(c);

    return c.json<ReleaseSummary[]>(await listReleases(db, project.id));
});
// endregion

// region Create
projects.post('/', requireRole('sudoer'), async (c) => {
    const audit = await releaseAudit(c, 'release_project.create');
    const body = parse(projectCreate, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message);

    const db = await useAdminDatabase(c);
    let project: ReleaseProjectData;
    try {
        project = await transaction(db, async () => {
            const id = await createProject(db, body.data);
            await audit.success({ id, slug: body.data.slug });
            return (await getProject(db, body.data.slug))!;
        });
    } catch (error) {
        const message = conflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, {
            slug: body.data.slug,
        });
    }
    const { session } = c.get('adminSession')!;
    const [answer] = await withCanManage(db, session, [project]);
    return c.json<ReleaseProjectResponse>(answer!, 201);
});
// endregion

// region Edit
/** The settings a project edit compares, without its branches' counts. */
function settings(project: ReleaseProject & { branches: ReleaseBranch[] }) {
    return {
        slug: project.slug,
        name: project.name,
        cdnPrefix: project.cdnPrefix,
        multiBuild: project.multiBuild,
        versionFolders: project.versionFolders,
        targetSoftware: project.targetSoftware,
        repositoryUrl: project.repositoryUrl,
        gitTagFormat: project.gitTagFormat,
        fileNameTemplate: project.fileNameTemplate,
        changelogPresets: project.changelogPresets,
        branches: project.branches.map(({ key, prefix, description }) => ({
            key,
            prefix,
            description,
        })),
    } satisfies ProjectInput;
}

/**
 * What an edit changes that forms download URLs: the CDN folder, version folders, and the key or
 * prefix of each branch. A branch that's added or removed changes no existing URL.
 */
function pathChanges(before: ProjectInput, after: ProjectInput) {
    const changes: string[] = [];
    if (before.cdnPrefix !== after.cdnPrefix) changes.push('cdnPrefix');
    if (before.versionFolders !== after.versionFolders) {
        changes.push('versionFolders');
    }
    for (const branch of after.branches) {
        const old = before.branches.find((b) => b.key === branch.key);
        if (old && old.prefix !== branch.prefix) {
            changes.push(`branches.${branch.key}.prefix`);
        }
    }
    return changes;
}

type EditOutcome =
    | { status: 'missing' }
    | { status: 'stale' }
    | { status: 'locked'; fields: string[] }
    | { status: 'mapped'; branch: string }
    | { status: 'unconfirmed'; fields: string[] }
    | { status: 'saved'; project: ReleaseProjectData };

projects.patch('/:slug', async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    if (!slug.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_project.update');
    const refused = await guardProjectSlug(c, audit, slug.data);
    if (refused) return refused;
    const body = parse(projectEdit, await readJson(c));
    if (!body.ok) {
        return badRequest(c, audit, body.message, { slug: slug.data });
    }

    const { updatedAt, ...input } = body.data;
    const { hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    let outcome: EditOutcome;
    try {
        outcome = await transaction(db, async (): Promise<EditOutcome> => {
            const locked = await lockProject(db, slug.data, updatedAt);
            if (!locked) return { status: 'missing' };
            if (!locked.current) return { status: 'stale' };

            const before = settings(locked.project);
            const paths = pathChanges(before, input);
            if (locked.project.published) {
                const fields =
                    before.slug === input.slug ? paths : ['slug', ...paths];
                if (fields.length > 0) return { status: 'locked', fields };
            }
            const removed = before.branches
                .map((branch) => branch.key)
                .filter((key) => !input.branches.some((b) => b.key === key));
            if (removed.length > 0) {
                const [branch] = await mappedBranchKeys(
                    db,
                    locked.project.id,
                    removed,
                );
                if (branch !== undefined) return { status: 'mapped', branch };
            }
            if (paths.length > 0 && !(await consumeDanger(db, hash))) {
                return { status: 'unconfirmed', fields: paths };
            }

            await updateProject(db, locked.project.id, input);
            await audit.success({
                id: locked.project.id,
                slug: input.slug,
                changed: changedFields(before, input),
            });
            return {
                status: 'saved',
                project: (await getProject(db, input.slug))!,
            };
        });
    } catch (error) {
        const message = conflictMessage(error);
        if (!message) throw error;
        return conflict(c, audit, 'conflict', message, { slug: slug.data });
    }

    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'stale':
            return staleRow(c, audit, { slug: slug.data }, 'project');
        case 'locked':
            return conflict(
                c,
                audit,
                'locked',
                "A release of this project has been published, so its slug, CDN folder, version folders and branch prefixes can't change.",
                { slug: slug.data, fields: outcome.fields },
            );
        case 'mapped':
            return conflict(
                c,
                audit,
                'conflict',
                `The branch "${outcome.branch}" is mapped to a JetBrains Marketplace channel by a listing. Change the listing's channel mapping first.`,
                { slug: slug.data },
            );
        case 'unconfirmed':
            return audit.fail(
                'denied',
                new InvalidAttempt(c, 'Confirmation required', 403),
                {
                    reason: 'confirmation_required',
                    slug: slug.data,
                    fields: outcome.fields,
                },
            );
        case 'saved':
            return c.json<ReleaseProjectResponse>(
                (
                    await withCanManage(db, c.get('adminSession')!.session, [
                        outcome.project,
                    ])
                )[0]!,
            );
    }
});
// endregion

projects.route('/', managerRoutes);
projects.route('/', keyRoutes);
