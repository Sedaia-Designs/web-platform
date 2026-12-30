import type { Client } from 'pg';
import type { CiTarget } from '~/v2/admin/releases/types';

/**
 * Where a CI key's builds go: the project, the branches the key may write and the build slots
 * of the project's latest release. Shared by the key setup block in the admin panel and
 * `GET /v2/ci/whoami`.
 */

/** The latest release: the Latest label on the first allowed branch that has one. */
const LATEST_RELEASE = `SELECT r.id
       FROM releases r
       JOIN release_branches b
         ON b.project_id = r.project_id AND b.branch_key = r.branch_key
       LEFT JOIN release_status_labels l
         ON l.release_id = r.id AND l.label = 'latest'
       WHERE r.project_id = $1
         AND r.branch_key = ANY ($2::text[])
         AND r.delete_after IS NULL
       ORDER BY (l.release_id IS NULL),
                CASE WHEN l.release_id IS NOT NULL THEN b.display_order END,
                r.created_at DESC,
                r.id
       LIMIT 1`;

/**
 * Builds the target of a project for a key.
 *
 * The latest release is the one holding the Latest label on the first allowed branch that has
 * one; otherwise the most recently created release on an allowed branch that isn't deleted;
 * otherwise there is none and `builds` is empty. A draft counts, so a project that has only
 * drafts still shows its build slots.
 *
 * @param db The admin database client.
 * @param projectId The key's project.
 * @param allowed The key's branch keys; empty means every branch of the project.
 * @return The target, or `null` when the project doesn't exist.
 */
export async function ciTarget(
    db: Client,
    projectId: string,
    allowed: string[],
): Promise<CiTarget | null> {
    const project = await db.query<{
        slug: string;
        fileNameTemplate: string | null;
    }>({
        text: `SELECT slug, file_name_template AS "fileNameTemplate"
               FROM release_projects WHERE id = $1`,
        values: [projectId],
    });
    if (project.rows.length === 0) return null;

    const all = await db.query<{ key: string; prefix: string }>({
        text: `SELECT branch_key AS key, prefix
               FROM release_branches
               WHERE project_id = $1
               ORDER BY display_order`,
        values: [projectId],
    });
    const branches = all.rows.filter(
        (branch) => allowed.length === 0 || allowed.includes(branch.key),
    );

    const builds = await db.query<{
        name: string;
        label: string;
        fileName: string;
    }>({
        text: `SELECT bu.build_key AS name, bu.label, bu.file_name AS "fileName"
               FROM release_builds bu
               WHERE bu.release_id = (${LATEST_RELEASE})
                 AND bu.delete_after IS NULL
               ORDER BY bu.display_order`,
        values: [projectId, branches.map((branch) => branch.key)],
    });

    return {
        project: project.rows[0]!.slug,
        branches: branches.map(({ key, prefix }) => ({ key, prefix })),
        fileNameTemplate: project.rows[0]!.fileNameTemplate,
        builds: builds.rows,
    };
}
