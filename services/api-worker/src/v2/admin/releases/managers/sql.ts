// region Imports
import type { AccountRole } from '@sedaia/types/database';
import type { Client } from 'pg';
import type { ReleaseProjectManager } from '../types';
// endregion

/**
 * Queries for who manages which release project (`admin.release_project_managers`), and the
 * lookups the manage check needs. Dates arrive as strings, built as JSON in Postgres like the
 * rest of the release queries.
 */

/** A user a grant can name. */
export interface ManagerCandidate {
    id: string;
    username: string;
    role: AccountRole;
    disabled: boolean;
}

/** The id of the project a release belongs to. `null` when no release has the id. */
export async function releaseProjectId(
    db: Client,
    releaseId: string,
): Promise<string | null> {
    const { rows } = await db.query<{ project_id: string }>({
        text: 'SELECT project_id FROM releases WHERE id = $1',
        values: [releaseId],
    });
    return rows[0]?.project_id ?? null;
}

/** The id of the project with a slug. `null` when no project has it. */
export async function projectIdBySlug(
    db: Client,
    slug: string,
): Promise<string | null> {
    const { rows } = await db.query<{ id: string }>({
        text: 'SELECT id FROM release_projects WHERE slug = $1',
        values: [slug],
    });
    return rows[0]?.id ?? null;
}

/** Whether a manager row gives `userId` manage on the project. */
export async function isProjectManager(
    db: Client,
    userId: string,
    projectId: string,
): Promise<boolean> {
    const { rows } = await db.query<{ manager: boolean }>({
        text: `SELECT EXISTS (
                   SELECT FROM admin.release_project_managers
                   WHERE project_id = $1 AND user_id = $2
               ) AS manager`,
        values: [projectId, userId],
    });
    return rows[0]!.manager;
}

/** The ids of every project a manager row gives `userId` manage on. */
export async function managedProjectIds(
    db: Client,
    userId: string,
): Promise<string[]> {
    const { rows } = await db.query<{ project_id: string }>({
        text: 'SELECT project_id FROM admin.release_project_managers WHERE user_id = $1',
        values: [userId],
    });
    return rows.map((row) => row.project_id);
}

/** One manager row `m` as a {@link ReleaseProjectManager}, up to its `WHERE`. */
const managerSelect = `SELECT jsonb_build_object(
                   'username', u.username,
                   'displayName', u.display_name,
                   'role', u.role,
                   'grantedAt', m.granted_at,
                   'grantedBy', g.username
               ) AS manager
               FROM admin.release_project_managers m
               JOIN admin.users u ON u.id = m.user_id
               LEFT JOIN admin.users g ON g.id = m.granted_by`;

/** A project's managers, by username. Root and sudoers are listed only when they have a row. */
export async function listManagers(
    db: Client,
    projectId: string,
): Promise<ReleaseProjectManager[]> {
    const { rows } = await db.query<{ manager: ReleaseProjectManager }>({
        text: `${managerSelect}
               WHERE m.project_id = $1
               ORDER BY u.username`,
        values: [projectId],
    });
    return rows.map((row) => row.manager);
}

/** One manager of a project. `null` when the user has no row. */
export async function getManager(
    db: Client,
    projectId: string,
    userId: string,
): Promise<ReleaseProjectManager | null> {
    const { rows } = await db.query<{ manager: ReleaseProjectManager }>({
        text: `${managerSelect}
               WHERE m.project_id = $1 AND m.user_id = $2`,
        values: [projectId, userId],
    });
    return rows[0]?.manager ?? null;
}

/** The user with a username (case-insensitive). `null` when there is none. */
export async function findManagerCandidate(
    db: Client,
    username: string,
): Promise<ManagerCandidate | null> {
    const { rows } = await db.query<ManagerCandidate>({
        text: `SELECT id, username, role, disabled_at IS NOT NULL AS disabled
               FROM admin.users
               WHERE username = lower($1)`,
        values: [username],
    });
    return rows[0] ?? null;
}

/**
 * Makes `userId` a manager of the project, keeping an existing row as it is.
 *
 * @return Whether a row was added; `false` when the user already managed the project.
 */
export async function addManager(
    db: Client,
    projectId: string,
    userId: string,
    grantedBy: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `INSERT INTO admin.release_project_managers (project_id, user_id, granted_by)
               VALUES ($1, $2, $3)
               ON CONFLICT (project_id, user_id) DO NOTHING`,
        values: [projectId, userId, grantedBy],
    });
    return rowCount === 1;
}

/** Removes a manager row. `false` when the user wasn't a manager of the project. */
export async function removeManager(
    db: Client,
    projectId: string,
    userId: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `DELETE FROM admin.release_project_managers
               WHERE project_id = $1 AND user_id = $2`,
        values: [projectId, userId],
    });
    return rowCount === 1;
}
