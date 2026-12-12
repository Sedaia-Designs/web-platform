// region Imports
import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { gitTag } from '@sedaia/lib';
import type { Client } from 'pg';
import { EXCLUSIVE_LABELS, isExclusive } from './labels';
import type { ProjectInput } from './schemas';
import type {
    ReleaseBranch,
    ReleaseProjectResponse,
    ReleaseResponse,
    ReleaseSummary,
} from './types';
import { displayMajor, displayVersion } from './versions';
// endregion

/**
 * Queries for the release routes. Rows are built as JSON in Postgres, as for renders, so dates
 * arrive as strings rather than `Date`s shifted into the Worker's zone.
 */

// region Projects
/** One `release_projects` row `p` as a {@link ReleaseProjectResponse}. */
const projectJson = `jsonb_build_object(
    'id', p.id,
    'slug', p.slug,
    'name', p.name,
    'cdnPrefix', p.cdn_prefix,
    'multiBuild', p.multi_build,
    'versionFolders', p.version_folders,
    'targetSoftware', p.target_software,
    'repositoryUrl', p.repository_url,
    'gitTagFormat', p.git_tag_format,
    'fileNameTemplate', p.file_name_template,
    'changelogPresets', to_jsonb(p.changelog_presets),
    'updatedAt', p.updated_at,
    'published', EXISTS (SELECT FROM releases r WHERE r.project_id = p.id AND r.publish_date IS NOT NULL),
    'branches', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'key', b.branch_key,
            'prefix', b.prefix,
            'description', b.description,
            'latest', (
                SELECT jsonb_build_object('id', r.id, 'version', r.version)
                FROM release_status_labels l
                JOIN releases r ON r.id = l.release_id
                WHERE l.project_id = b.project_id AND l.branch_key = b.branch_key AND l.label = 'latest'
            ),
            'drafts', (
                SELECT count(*) FROM releases r
                WHERE r.project_id = b.project_id AND r.branch_key = b.branch_key
                  AND r.publish_date IS NULL AND r.delete_after IS NULL
            ),
            'scheduled', (
                SELECT count(*) FROM releases r
                WHERE r.project_id = b.project_id AND r.branch_key = b.branch_key
                  AND r.publish_date > catalog_today() AND r.delete_after IS NULL
            )
        ) ORDER BY b.display_order)
        FROM release_branches b
        WHERE b.project_id = p.id
    ), '[]'::jsonb)
)`;

/** Lists every project with its branches, by name. */
export async function listProjects(
    db: Client,
): Promise<ReleaseProjectResponse[]> {
    const { rows } = await db.query<{ project: ReleaseProjectResponse }>(
        `SELECT ${projectJson} AS project FROM release_projects p ORDER BY p.name, p.slug`,
    );
    return rows.map((row) => row.project);
}

/** Loads one project by slug. `null` when no project has it. */
export async function getProject(
    db: Client,
    slug: string,
): Promise<ReleaseProjectResponse | null> {
    const { rows } = await db.query<{ project: ReleaseProjectResponse }>({
        text: `SELECT ${projectJson} AS project FROM release_projects p WHERE p.slug = $1`,
        values: [slug],
    });
    return rows[0]?.project ?? null;
}

/**
 * Locks one project's row until the transaction ends, so two edits of it run one after the
 * other, and loads it.
 *
 * @param updatedAt The row version the panel loaded.
 * @return The project, and whether `updatedAt` is still its version; `null` when no project has
 *     the slug.
 */
export async function lockProject(
    db: Client,
    slug: string,
    updatedAt: string,
): Promise<{ project: ReleaseProjectResponse; current: boolean } | null> {
    const { rows } = await db.query<{
        project: ReleaseProjectResponse;
        current: boolean;
    }>({
        text: `SELECT ${projectJson} AS project, p.updated_at = $2::timestamptz AS current
               FROM release_projects p
               WHERE p.slug = $1
               FOR UPDATE OF p`,
        values: [slug, updatedAt],
    });
    return rows[0] ?? null;
}

const projectColumns = `slug, name, cdn_prefix, multi_build, version_folders, target_software,
    repository_url, git_tag_format, file_name_template, changelog_presets`;

function projectValues(input: ProjectInput): unknown[] {
    return [
        input.slug,
        input.name,
        input.cdnPrefix,
        input.multiBuild,
        input.versionFolders,
        input.targetSoftware,
        input.repositoryUrl,
        input.gitTagFormat,
        input.fileNameTemplate,
        input.changelogPresets,
    ];
}

/**
 * Inserts or updates a project's branches, in the order given, and removes the ones left out.
 * A branch that still has releases can't be removed: its foreign key refuses it.
 */
async function saveBranches(
    db: Client,
    projectId: string,
    branches: ReleaseBranch[],
): Promise<void> {
    // Branches swap places in display order, which is unique
    await db.query(
        `SET CONSTRAINTS release_branches_project_id_display_order_key DEFERRED`,
    );
    await db.query({
        text: `DELETE FROM release_branches WHERE project_id = $1 AND branch_key <> ALL ($2::text[])`,
        values: [projectId, branches.map((b) => b.key)],
    });
    await db.query({
        text: `INSERT INTO release_branches (project_id, branch_key, prefix, description, display_order)
               SELECT $1, b.key, b.prefix, b.description, b.ord - 1
               FROM unnest($2::text[], $3::text[], $4::text[]) WITH ORDINALITY AS b (key, prefix, description, ord)
               ON CONFLICT (project_id, branch_key) DO UPDATE
               SET prefix = EXCLUDED.prefix,
                   description = EXCLUDED.description,
                   display_order = EXCLUDED.display_order`,
        values: [
            projectId,
            branches.map((b) => b.key),
            branches.map((b) => b.prefix),
            branches.map((b) => b.description),
        ],
    });
}

/** Inserts a project and its branches. Call it in a transaction. @return The new project's id. */
export async function createProject(
    db: Client,
    input: ProjectInput,
): Promise<string> {
    const { rows } = await db.query<{ id: string }>({
        text: `INSERT INTO release_projects (${projectColumns})
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[])
               RETURNING id`,
        values: projectValues(input),
    });
    const id = rows[0]!.id;
    await saveBranches(db, id, input.branches);
    return id;
}

/**
 * Saves every setting of a project and its branches. Call it in a transaction, after
 * {@link lockProject}; a saved project's `updated_at` changes even when only its branches did.
 */
export async function updateProject(
    db: Client,
    id: string,
    input: ProjectInput,
): Promise<void> {
    await db.query({
        text: `UPDATE release_projects
               SET (${projectColumns}) = ($2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text[])
               WHERE id = $1`,
        values: [id, ...projectValues(input)],
    });
    await saveBranches(db, id, input.branches);
}
// endregion

// region Releases
/** The fields shared by a release summary and a full release, from `releases r`, its project `p` and branch `b`. */
const summaryFields = `
    'id', r.id,
    'projectSlug', p.slug,
    'branchKey', r.branch_key,
    'version', r.version,
    'prefix', b.prefix,
    'state', CASE
        WHEN r.delete_after IS NOT NULL THEN 'deleting'
        WHEN r.publish_date IS NULL THEN 'draft'
        WHEN r.publish_date > catalog_today() THEN 'scheduled'
        WHEN r.hidden THEN 'hidden'
        ELSE 'published'
    END,
    'publishDate', r.publish_date,
    'undated', r.undated,
    'hidden', r.hidden,
    'labels', COALESCE((
        SELECT jsonb_agg(l.label ORDER BY l.label)
        FROM release_status_labels l
        WHERE l.release_id = r.id
    ), '[]'::jsonb),
    'builds', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', bu.id,
            'buildKey', bu.build_key,
            'label', bu.label,
            'fileName', bu.file_name,
            'sizeBytes', bu.size_bytes,
            'uploaded', bu.uploaded_at IS NOT NULL,
            'published', bu.published_at IS NOT NULL,
            'deleteAfter', bu.delete_after
        ) ORDER BY bu.display_order)
        FROM release_builds bu
        WHERE bu.release_id = r.id
    ), '[]'::jsonb),
    'updatedAt', r.updated_at,
    'deleteAfter', r.delete_after`;

const releaseJson = `jsonb_build_object(${summaryFields},
    'productName', r.product_name,
    'requiresVersion', r.requires_version,
    'requiresVersionBasis', r.requires_version_basis,
    'license', r.license_name,
    'changelog', r.changelog_md,
    'notes', r.notes_md,
    'createdAt', r.created_at,
    'gitTagFormat', p.git_tag_format
)`;

const releaseFrom = `releases r
    JOIN release_projects p ON p.id = r.project_id
    JOIN release_branches b ON b.project_id = r.project_id AND b.branch_key = r.branch_key`;

/** A summary as the query builds it: with its branch's prefix, before the displayed versions are added. */
type SummaryRow = Omit<ReleaseSummary, 'displayVersion' | 'major'> & {
    prefix: string;
};
type ReleaseRow = Omit<
    ReleaseResponse,
    'displayVersion' | 'major' | 'gitTag'
> & {
    prefix: string;
    gitTagFormat: string;
};

/** Adds the displayed version and major to a summary row. */
export function toSummary({ prefix, ...row }: SummaryRow): ReleaseSummary {
    return {
        ...row,
        displayVersion: displayVersion(prefix, row.version),
        major: displayMajor(prefix, row.version),
    };
}

/** Adds the displayed version, major and git tag to a release row. */
export function toRelease({
    prefix,
    gitTagFormat,
    ...row
}: ReleaseRow): ReleaseResponse {
    return {
        ...row,
        displayVersion: displayVersion(prefix, row.version),
        major: displayMajor(prefix, row.version),
        gitTag: gitTag(gitTagFormat, {
            version: row.version,
            prefix,
            branch: row.branchKey,
        }),
    };
}

/** Lists a project's releases, deleted ones included: by branch display order, then highest version first. */
export async function listReleases(
    db: Client,
    projectId: string,
): Promise<ReleaseSummary[]> {
    const { rows } = await db.query<{ release: SummaryRow }>({
        text: `SELECT jsonb_build_object(${summaryFields}) AS release
               FROM ${releaseFrom}
               WHERE r.project_id = $1
               ORDER BY b.display_order, r.version_sort DESC`,
        values: [projectId],
    });
    return rows.map((row) => toSummary(row.release));
}

/** Loads one release. `null` when no release has the id. */
export async function getRelease(
    db: Client,
    id: string,
): Promise<ReleaseResponse | null> {
    const { rows } = await db.query<{ release: ReleaseRow }>({
        text: `SELECT ${releaseJson} AS release FROM ${releaseFrom} WHERE r.id = $1`,
        values: [id],
    });
    return rows[0] ? toRelease(rows[0].release) : null;
}

/** A release locked for a change, with what the change is checked against. */
export interface LockedRelease {
    release: ReleaseResponse;
    projectId: string;
    /** Whether the `updatedAt` sent is still the release's version; true when none was sent. */
    current: boolean;
    /** Every branch of the release's project, in display order. */
    branches: ReleaseBranch[];
}

/**
 * Locks one release's row until the transaction ends, so two changes to it run one after the
 * other, and loads it.
 *
 * @param updatedAt The row version the editor loaded, for an edit that checks it.
 * @return The release, or `null` when no release has the id.
 */
export async function lockRelease(
    db: Client,
    id: string,
    updatedAt?: string,
): Promise<LockedRelease | null> {
    const { rows } = await db.query<{
        release: ReleaseRow;
        project_id: string;
        current: boolean;
        branches: ReleaseBranch[];
    }>({
        text: `SELECT ${releaseJson} AS release,
                      r.project_id,
                      $2::timestamptz IS NULL OR r.updated_at = $2::timestamptz AS current,
                      (SELECT jsonb_agg(jsonb_build_object(
                                  'key', pb.branch_key, 'prefix', pb.prefix, 'description', pb.description
                              ) ORDER BY pb.display_order)
                       FROM release_branches pb WHERE pb.project_id = r.project_id) AS branches
               FROM ${releaseFrom}
               WHERE r.id = $1
               FOR UPDATE OF r`,
        values: [id, updatedAt ?? null],
    });
    const row = rows[0];
    if (!row) return null;
    return {
        release: toRelease(row.release),
        projectId: row.project_id,
        current: row.current,
        branches: row.branches,
    };
}

/** The columns a release write sets, by name. */
export interface ReleaseColumns {
    branch_key: string;
    version: string;
    product_name: string | null;
    requires_version: string | null;
    requires_version_basis: 'stated' | 'current at release' | null;
    license_name: string | null;
    changelog_md: string;
    notes_md: string;
    hidden: boolean;
}

/** Inserts a draft release. @return Its id. */
export async function createRelease(
    db: Client,
    projectId: string,
    columns: Omit<ReleaseColumns, 'hidden'>,
): Promise<string> {
    const names = Object.keys(columns) as (keyof typeof columns)[];
    const { rows } = await db.query<{ id: string }>({
        text: `INSERT INTO releases (project_id, ${names.join(', ')})
               VALUES ($1, ${names.map((_, i) => `$${i + 2}`).join(', ')})
               RETURNING id`,
        values: [projectId, ...names.map((name) => columns[name])],
    });
    return rows[0]!.id;
}

/** Sets some of a release's columns. Call it after {@link lockRelease}, with at least one column. */
export async function updateRelease(
    db: Client,
    id: string,
    columns: Partial<ReleaseColumns>,
): Promise<void> {
    const names = Object.keys(columns) as (keyof ReleaseColumns)[];
    await db.query({
        text: `UPDATE releases
               SET ${names.map((name, i) => `${name} = $${i + 2}`).join(', ')}
               WHERE id = $1`,
        values: [id, ...names.map((name) => columns[name])],
    });
}
// endregion

// region Labels
/**
 * Gives a release exactly `labels`. Each exclusive label it gains comes off the release holding
 * it in the same scope (see `EXCLUSIVE_LABELS`). Call it in a transaction, after
 * {@link lockRelease}; it takes a lock on the project's labels until the transaction ends, so two
 * moves of one label can't both get in.
 *
 * @param release The release, its project and its branch.
 * @param labels The labels it's to have; any others come off.
 * @param userId Who set them.
 * @return Each exclusive label that moved, with the id of the release it came off.
 */
export async function setLabels(
    db: Client,
    release: { id: string; projectId: string; branchKey: string },
    labels: readonly ReleaseStatusLabel[],
    userId: string,
): Promise<Partial<Record<ReleaseStatusLabel, string>>> {
    await db.query({
        text: `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
        values: [`release_status_labels:project:${release.projectId}`],
    });
    await db.query({
        text: `DELETE FROM release_status_labels WHERE release_id = $1 AND label <> ALL ($2::text[])`,
        values: [release.id, labels],
    });

    const movedFrom: Partial<Record<ReleaseStatusLabel, string>> = {};
    for (const label of labels.filter(isExclusive)) {
        const byBranch = EXCLUSIVE_LABELS[label] === 'branch';
        const { rows } = await db.query<{ release_id: string }>({
            text: `DELETE FROM release_status_labels
                   WHERE label = $1 AND project_id = $2 AND release_id <> $3
                     ${byBranch ? 'AND branch_key = $4' : ''}
                   RETURNING release_id`,
            values: byBranch
                ? [label, release.projectId, release.id, release.branchKey]
                : [label, release.projectId, release.id],
        });
        if (rows[0]) movedFrom[label] = rows[0].release_id;
    }

    await db.query({
        text: `INSERT INTO release_status_labels (release_id, project_id, branch_key, label, set_by)
               SELECT $1, $2, $3, label, $5 FROM unnest($4::text[]) AS label
               ON CONFLICT (release_id, label) DO NOTHING`,
        values: [
            release.id,
            release.projectId,
            release.branchKey,
            labels,
            userId,
        ],
    });
    return movedFrom;
}
// endregion
