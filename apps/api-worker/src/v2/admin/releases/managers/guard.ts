// region Imports
import type { SessionRow } from '@sedaia/types/database';
import type { Context } from 'hono';
import type { Client } from 'pg';
import type { AppEnv } from '~/env.ts';
import { InvalidAttempt, useAdminDatabase, type Audit } from '~/v2/admin/lib';
import { notFound } from '../request';
import type { ReleaseProjectData, ReleaseProjectResponse } from '../types';
import {
    isProjectManager,
    managedProjectIds,
    projectIdBySlug,
    releaseProjectId,
} from './sql';
// endregion

/**
 * The manage check for release writes. A root or sudoer manages every project; a `user` only
 * with a row in `admin.release_project_managers`. A non-manager is answered 403 `Forbidden`, like
 * `requireRole`, and audited as `denied` with reason `forbidden`. A project or release that
 * doesn't exist is answered 404 first, so only an existing one answers 403.
 *
 * Each guard returns the refusal to send, or `null` when the session may go on. A read route
 * passes no audit, so its refusal isn't recorded.
 */

/** Whether the session holds manage on the project, without a query for root and sudoers. */
export async function canManageProject(
    db: Client,
    session: Pick<SessionRow, 'user_id' | 'role'>,
    projectId: string,
): Promise<boolean> {
    if (session.role !== 'user') return true;
    return isProjectManager(db, session.user_id, projectId);
}

/**
 * Adds `canManage` for the session to projects as the queries load them, with one query for the
 * projects the session's user manages rather than one per project.
 */
export async function withCanManage(
    db: Client,
    session: Pick<SessionRow, 'user_id' | 'role'>,
    projects: ReleaseProjectData[],
): Promise<ReleaseProjectResponse[]> {
    const managed =
        session.role === 'user'
            ? new Set(await managedProjectIds(db, session.user_id))
            : null;
    return projects.map((project) => ({
        ...project,
        canManage: managed === null || managed.has(project.id),
    }));
}

/** Answers the 403 for a session without manage, audited unless the route (a read) has no audit. */
function forbidden(
    c: Context<AppEnv>,
    audit: Audit | null,
    details: Record<string, unknown>,
): Promise<Response> {
    const attempt = new InvalidAttempt(c, 'Forbidden', 403);
    if (audit === null) return attempt.respond();
    return audit.fail('denied', attempt, { reason: 'forbidden', ...details });
}

/**
 * The manage guard for a route keyed by project id. `details` go in the denial's audit entry.
 */
export async function guardProject(
    c: Context<AppEnv>,
    audit: Audit | null,
    projectId: string,
    details: Record<string, unknown> = {},
): Promise<Response | null> {
    const { session } = c.get('adminSession')!;
    if (session.role !== 'user') return null;
    const db = await useAdminDatabase(c);
    if (await canManageProject(db, session, projectId)) return null;
    return forbidden(c, audit, { project: projectId, ...details });
}

/** The manage guard for a route keyed by project slug; 404 when no project has it. */
export async function guardProjectSlug(
    c: Context<AppEnv>,
    audit: Audit | null,
    slug: string,
    details: Record<string, unknown> = {},
): Promise<Response | null> {
    const { session } = c.get('adminSession')!;
    if (session.role !== 'user') return null;
    const db = await useAdminDatabase(c);
    const projectId = await projectIdBySlug(db, slug);
    if (projectId === null) return notFound(c);
    if (await canManageProject(db, session, projectId)) return null;
    return forbidden(c, audit, { project: slug, ...details });
}

/**
 * The manage guard for a route keyed by release id, which resolves the release's project; 404
 * when no release has the id.
 */
export async function guardRelease(
    c: Context<AppEnv>,
    audit: Audit | null,
    releaseId: string,
    details: Record<string, unknown> = {},
): Promise<Response | null> {
    const { session } = c.get('adminSession')!;
    if (session.role !== 'user') return null;
    const db = await useAdminDatabase(c);
    const projectId = await releaseProjectId(db, releaseId);
    if (projectId === null) return notFound(c);
    if (await canManageProject(db, session, projectId)) return null;
    return forbidden(c, audit, { id: releaseId, ...details });
}
