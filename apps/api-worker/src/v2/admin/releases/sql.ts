// region Imports
import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { gitTag } from '@sedaia/lib';
import type { Client } from 'pg';
import { EXCLUSIVE_LABELS, isExclusive } from './labels';
import {
    RELEASE_STAGING_PREFIX,
    STORAGE_BUCKET,
} from '~/v2/admin/constants.ts';
import type { VersionedListing } from './listing-versions';
import type { ProjectInput } from './schemas';
import type { UploadOwner } from './service/actor';
import type {
    ReleaseBuild,
    ReleaseBranch,
    ReleaseListingVersion,
    ReleaseProjectData,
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
/** One `release_projects` row `p` as a {@link ReleaseProjectData}. */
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
    ), '[]'::jsonb),
    'listings', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'id', li.id,
            'platform', li.platform,
            'state', li.state,
            'hidden', li.hidden
        ) ORDER BY li.display_order)
        FROM release_listings li
        WHERE li.project_id = p.id
    ), '[]'::jsonb)
)`;

/** Lists every project with its branches, by name. */
export async function listProjects(db: Client): Promise<ReleaseProjectData[]> {
    const { rows } = await db.query<{ project: ReleaseProjectData }>(
        `SELECT ${projectJson} AS project FROM release_projects p ORDER BY p.name, p.slug`,
    );
    return rows.map((row) => row.project);
}

/** Loads one project by slug. `null` when no project has it. */
export async function getProject(
    db: Client,
    slug: string,
): Promise<ReleaseProjectData | null> {
    const { rows } = await db.query<{ project: ReleaseProjectData }>({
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
): Promise<{ project: ReleaseProjectData; current: boolean } | null> {
    const { rows } = await db.query<{
        project: ReleaseProjectData;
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
/** The fields of a build summary, from `release_builds bu`. */
const buildSummaryFields = `
    'id', bu.id,
    'buildKey', bu.build_key,
    'label', bu.label,
    'fileName', bu.file_name,
    'sizeBytes', bu.size_bytes,
    'uploaded', bu.uploaded_at IS NOT NULL,
    'published', bu.published_at IS NOT NULL,
    'deleteAfter', bu.delete_after`;

/** One `release_builds` row `bu` as a {@link ReleaseBuild}. */
const buildJson = `jsonb_build_object(${buildSummaryFields},
    'notes', bu.notes,
    'sha256', bu.sha256,
    'contentType', bu.content_type,
    'uploadedAt', bu.uploaded_at,
    'cdnPath', bu.cdn_path,
    'publishedAt', bu.published_at,
    'updatedAt', bu.updated_at
)`;

/** Release `r`'s builds, each as `json`, in display order. */
function buildsOf(json: string): string {
    return `COALESCE((
        SELECT jsonb_agg(${json} ORDER BY bu.display_order)
        FROM release_builds bu
        WHERE bu.release_id = r.id
    ), '[]'::jsonb)`;
}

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
    'listingVersions', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('listingId', v.listing_id, 'version', v.version)
                         ORDER BY m.display_order)
        FROM release_listing_versions v
        JOIN release_listings m ON m.id = v.listing_id
        WHERE v.release_id = r.id
    ), '[]'::jsonb),
    'createdByApiKey', (
        SELECT jsonb_build_object('id', k.id, 'name', k.name, 'scope', k.scope)
        FROM admin.api_keys k
        WHERE k.id = r.created_by_api_key
    ),
    'updatedAt', r.updated_at,
    'deleteAfter', r.delete_after`;

const summaryJson = `jsonb_build_object(${summaryFields},
    'builds', ${buildsOf(`jsonb_build_object(${buildSummaryFields})`)}
)`;

const releaseJson = `jsonb_build_object(${summaryFields},
    'builds', ${buildsOf(buildJson)},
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
        text: `SELECT ${summaryJson} AS release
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
    /** Whether the project holds several builds per release. */
    multiBuild: boolean;
    /** The project's folder under `downloads/` on the CDN, ending in `/`. */
    cdnPrefix: string;
    /** Whether each version has its own folder under its major's. */
    versionFolders: boolean;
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
        multi_build: boolean;
        cdn_prefix: string;
        version_folders: boolean;
    }>({
        text: `SELECT ${releaseJson} AS release,
                      r.project_id,
                      p.multi_build,
                      p.cdn_prefix,
                      p.version_folders,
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
        multiBuild: row.multi_build,
        cdnPrefix: row.cdn_prefix,
        versionFolders: row.version_folders,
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

/**
 * Inserts a draft release; `created_by_api_key` is the key that made it, left out for a user's.
 *
 * @return Its id.
 */
export async function createRelease(
    db: Client,
    projectId: string,
    columns: Omit<ReleaseColumns, 'hidden'> & { created_by_api_key?: string },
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

/**
 * Bumps a release's row version, for a change to something it holds in another table (its
 * listing versions), so an editor with it open sees the change as stale. Call it after
 * {@link lockRelease}.
 */
export async function touchRelease(db: Client, id: string): Promise<void> {
    await db.query({
        text: `UPDATE releases SET updated_at = now() WHERE id = $1`,
        values: [id],
    });
}
// endregion

// region Listing versions
/**
 * Lists a project's listings with the switch and scheme their versions are checked against.
 * Call it after {@link lockProject}, so a listing edit can't change them before the write.
 */
export async function listVersionedListings(
    db: Client,
    projectId: string,
): Promise<VersionedListing[]> {
    const { rows } = await db.query<VersionedListing>({
        text: `SELECT id, per_release_versions AS "perReleaseVersions",
                      version_scheme AS "versionScheme"
               FROM release_listings WHERE project_id = $1`,
        values: [projectId],
    });
    return rows;
}

/**
 * Gives a release exactly the listing versions sent for the listings that have their own
 * versions: any of those it has but isn't sent come off. The versions of listings whose switch is
 * off stay, to be used if it's turned on again. Call it after {@link lockRelease} and
 * {@link listVersionedListings}, with versions already checked.
 */
export async function replaceListingVersions(
    db: Client,
    release: { id: string; projectId: string },
    versions: readonly ReleaseListingVersion[],
): Promise<void> {
    await db.query({
        text: `DELETE FROM release_listing_versions v
               USING release_listings m
               WHERE v.release_id = $1 AND m.id = v.listing_id AND m.per_release_versions`,
        values: [release.id],
    });
    if (versions.length === 0) return;
    await db.query({
        text: `INSERT INTO release_listing_versions (release_id, listing_id, project_id, version)
               SELECT $1, v.listing_id, $2, v.version
               FROM unnest($3::uuid[], $4::text[]) AS v (listing_id, version)`,
        values: [
            release.id,
            release.projectId,
            versions.map((v) => v.listingId),
            versions.map((v) => v.version),
        ],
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

// region Builds
/** A new build's columns. */
export interface NewBuild {
    build_key: string;
    label: string;
    notes: string | null;
    file_name: string;
}

/**
 * Adds builds to a release after its last one, in the order given. Call it in a transaction,
 * after {@link lockRelease} (or right after creating the release), so two adds can't take the
 * same place.
 *
 * @return The new builds' ids, in the order given.
 */
export async function insertBuilds(
    db: Client,
    releaseId: string,
    builds: readonly NewBuild[],
): Promise<string[]> {
    if (builds.length === 0) return [];
    const { rows } = await db.query<{ id: string; display_order: number }>({
        text: `INSERT INTO release_builds (release_id, build_key, label, notes, file_name, display_order)
               SELECT $1, b.build_key, b.label, b.notes, b.file_name,
                      (SELECT COALESCE(max(display_order) + 1, 0) FROM release_builds WHERE release_id = $1)
                          + b.ord - 1
               FROM unnest($2::text[], $3::text[], $4::text[], $5::text[])
                        WITH ORDINALITY AS b (build_key, label, notes, file_name, ord)
               ORDER BY b.ord
               RETURNING id, display_order`,
        values: [
            releaseId,
            builds.map((b) => b.build_key),
            builds.map((b) => b.label),
            builds.map((b) => b.notes),
            builds.map((b) => b.file_name),
        ],
    });
    return rows
        .sort((a, b) => a.display_order - b.display_order)
        .map((row) => row.id);
}

/**
 * Loads one build of a release and checks its row version.
 *
 * @param updatedAt The row version the editor loaded, for an edit that checks it.
 * @return The build and whether `updatedAt` is still its version (true when none was sent), or
 *     `null` when the release has no build with the id.
 */
export async function getBuild(
    db: Client,
    releaseId: string,
    buildId: string,
    updatedAt?: string,
): Promise<{ build: ReleaseBuild; current: boolean } | null> {
    const { rows } = await db.query<{ build: ReleaseBuild; current: boolean }>({
        text: `SELECT ${buildJson} AS build,
                          $3::timestamptz IS NULL OR bu.updated_at = $3::timestamptz AS current
                   FROM release_builds bu
                   WHERE bu.id = $1 AND bu.release_id = $2`,
        values: [buildId, releaseId, updatedAt ?? null],
    });
    return rows[0] ?? null;
}

/** The columns a build edit sets, by name. */
export interface BuildColumns {
    build_key: string;
    label: string;
    notes: string | null;
    file_name: string;
}

/**
 * Sets some of a build's columns. Call it after {@link lockRelease}, with at least one column.
 *
 * @param clearUpload Also forgets the build's verified file, for a file name change: the staged
 *     object is under the old name.
 */
export async function updateBuild(
    db: Client,
    buildId: string,
    columns: Partial<BuildColumns>,
    clearUpload = false,
): Promise<void> {
    const names = Object.keys(columns) as (keyof BuildColumns)[];
    const sets = names.map((name, i) => `${name} = $${i + 2}`);
    if (clearUpload) {
        sets.push(
            'size_bytes = NULL, sha256 = NULL, content_type = NULL, uploaded_at = NULL',
        );
    }
    await db.query({
        text: `UPDATE release_builds SET ${sets.join(', ')} WHERE id = $1`,
        values: [buildId, ...names.map((name) => columns[name])],
    });
}

/**
 * Puts a release's builds in the order given, which must be all of them. Only builds whose place
 * changes are written, so the others' row versions stay. Call it after {@link lockRelease}.
 *
 * @return Whether any build moved.
 */
export async function orderBuilds(
    db: Client,
    releaseId: string,
    buildIds: readonly string[],
): Promise<boolean> {
    // Builds swap places, which are unique; checked at commit
    await db.query(
        `SET CONSTRAINTS release_builds_release_id_display_order_key DEFERRED`,
    );
    const { rowCount } = await db.query({
        text: `UPDATE release_builds bu
               SET display_order = o.ord - 1
               FROM unnest($2::uuid[]) WITH ORDINALITY AS o (id, ord)
               WHERE bu.id = o.id AND bu.release_id = $1 AND bu.display_order <> o.ord - 1`,
        values: [releaseId, buildIds],
    });
    return (rowCount ?? 0) > 0;
}
// endregion

// region Uploads
/** A started build upload, as `admin.storage_uploads` holds it. */
export interface BuildUpload {
    id: string;
    key: string;
    expectedSize: number;
    contentType: string;
    sha256: string;
    expired: boolean;
}

/**
 * Starts a build upload: records it in `admin.storage_uploads`, so an abandoned one's object can
 * be found and removed, and forgets the build's verified file, since the `PUT` replaces the
 * object at its staging key. Any earlier upload of that key is dropped: only the latest can be
 * finished. Call it after {@link lockRelease}.
 *
 * @param window How long it can be finished, as a Postgres interval.
 * @return The upload's id.
 */
export async function startUpload(
    db: Client,
    upload: {
        buildId: string;
        key: string;
        size: number;
        contentType: string;
        sha256: string;
    } & UploadOwner,
    window: string,
): Promise<string> {
    await db.query({
        text: `UPDATE release_builds
               SET size_bytes = NULL, sha256 = NULL, content_type = NULL, uploaded_at = NULL
               WHERE id = $1 AND uploaded_at IS NOT NULL`,
        values: [upload.buildId],
    });
    await db.query({
        text: `DELETE FROM admin.storage_uploads WHERE bucket = $1 AND key = $2`,
        values: [STORAGE_BUCKET, upload.key],
    });
    const { rows } = await db.query<{ id: string }>({
        text: `INSERT INTO admin.storage_uploads
                   (bucket, key, expected_size, content_type, overwrite, user_id, api_key_id, expires_at, sha256)
               VALUES ($1, $2, $3, $4, false, $5, $6, now() + $7::interval, $8)
               RETURNING id`,
        values: [
            STORAGE_BUCKET,
            upload.key,
            upload.size,
            upload.contentType,
            'userId' in upload ? upload.userId : null,
            'apiKeyId' in upload ? upload.apiKeyId : null,
            window,
            upload.sha256,
        ],
    });
    return rows[0]!.id;
}

/**
 * Loads a build upload its owner started: a user, given by id, or a key, given as `{ apiKeyId }`.
 * Another owner's reads as missing, as does one of the storage panel's (no hash).
 *
 * @return The upload, expired or not, or `null`.
 */
export async function getUpload(
    db: Client,
    uploadId: string,
    owner: string | { apiKeyId: string },
): Promise<BuildUpload | null> {
    const { rows } = await db.query<BuildUpload>({
        text: `SELECT id, key, expected_size::float8 AS "expectedSize", content_type AS "contentType",
                      sha256, expires_at <= now() AS expired
               FROM admin.storage_uploads
               WHERE id = $1 AND bucket = $3 AND sha256 IS NOT NULL
                 AND ${typeof owner === 'string' ? 'user_id' : 'api_key_id'} = $2`,
        values: [
            uploadId,
            typeof owner === 'string' ? owner : owner.apiKeyId,
            STORAGE_BUCKET,
        ],
    });
    return rows[0] ?? null;
}

/** Removes a finished, refused or expired upload's row. @return Whether it was still there. */
export async function deleteUpload(
    db: Client,
    uploadId: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `DELETE FROM admin.storage_uploads WHERE id = $1`,
        values: [uploadId],
    });
    return (rowCount ?? 0) > 0;
}

/**
 * Records a build's verified file: its size, hash and content type, together with `uploaded_at`.
 * Call it after {@link lockRelease}.
 */
export async function recordUpload(
    db: Client,
    buildId: string,
    file: { size: number; sha256: string; contentType: string },
): Promise<void> {
    await db.query({
        text: `UPDATE release_builds
               SET size_bytes = $2, sha256 = $3, content_type = $4, uploaded_at = now()
               WHERE id = $1`,
        values: [buildId, file.size, file.sha256, file.contentType],
    });
}
// endregion

// region Publishing
/**
 * Takes the lock on one release's publishing, keyed on its id, until the transaction ends, so one
 * publish, build publish or unschedule of it runs at a time.
 *
 * @return Whether it was taken; `false` while another request holds it.
 */
export async function lockPublishing(
    db: Client,
    releaseId: string,
): Promise<boolean> {
    const { rows } = await db.query<{ locked: boolean }>({
        text: `SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS locked`,
        values: [`releases:id:${releaseId}`],
    });
    return rows[0]?.locked ?? false;
}

/**
 * Takes the lock on CDN paths until the transaction ends, waiting for a request that holds one,
 * so two builds can't both claim a path before either row says so. Taken in sorted order, so two
 * requests wanting the same paths can't wait on each other.
 *
 * @param paths CDN paths without `downloads/`.
 */
export async function lockCdnPaths(
    db: Client,
    paths: readonly string[],
): Promise<void> {
    for (const path of [...paths].sort()) {
        await db.query({
            text: `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
            values: [`release_builds:path:${path}`],
        });
    }
}

/** Today in the catalog's fixed zone, which the public view compares publish dates with. */
export async function catalogToday(db: Client): Promise<string> {
    const { rows } = await db.query<{ today: string }>(
        `SELECT catalog_today()::text AS today`,
    );
    return rows[0]!.today;
}

/** A build being published, with where its file now is. */
export interface PublishedBuild {
    id: string;
    /** Without `downloads/`. */
    cdnPath: string;
}

/**
 * Marks builds published at their CDN paths. Call it after {@link lockPublishing}, once the files
 * are copied.
 */
export async function publishBuilds(
    db: Client,
    builds: readonly PublishedBuild[],
): Promise<void> {
    await db.query({
        text: `UPDATE release_builds bu
               SET cdn_path = b.cdn_path, published_at = now()
               FROM unnest($1::uuid[], $2::text[]) AS b (id, cdn_path)
               WHERE bu.id = b.id`,
        values: [builds.map((b) => b.id), builds.map((b) => b.cdnPath)],
    });
}

/**
 * Publishes a draft release on `date`: today makes it public, a later date schedules it, and its
 * builds are marked published at their CDN paths. Call it after {@link lockPublishing}, once the
 * files are copied.
 */
export async function publishRelease(
    db: Client,
    releaseId: string,
    date: string,
    builds: readonly PublishedBuild[],
): Promise<void> {
    await db.query({
        text: `UPDATE releases SET publish_date = $2::date WHERE id = $1`,
        values: [releaseId, date],
    });
    await publishBuilds(db, builds);
}

/**
 * Makes a scheduled release a draft again: no date, its builds unpublished (their files back in
 * staging), and no labels, which a draft can't have. Call it after {@link lockPublishing}.
 */
export async function unscheduleRelease(
    db: Client,
    releaseId: string,
): Promise<void> {
    await db.query({
        text: `UPDATE release_builds SET cdn_path = NULL, published_at = NULL
               WHERE release_id = $1 AND published_at IS NOT NULL`,
        values: [releaseId],
    });
    await db.query({
        text: `DELETE FROM release_status_labels WHERE release_id = $1`,
        values: [releaseId],
    });
    await db.query({
        text: `UPDATE releases SET publish_date = NULL WHERE id = $1`,
        values: [releaseId],
    });
}
// endregion

// region Deletion
/**
 * Schedules a release for deletion `grace` (a Postgres interval) from now, or now with
 * `'0 seconds'`, which makes it due at once. Call it after {@link lockRelease}.
 */
export async function scheduleReleaseDeletion(
    db: Client,
    releaseId: string,
    grace: string,
): Promise<void> {
    await db.query({
        text: `UPDATE releases SET delete_after = now() + $2::interval WHERE id = $1`,
        values: [releaseId, grace],
    });
}

/**
 * Restores a release scheduled for deletion, while its time hasn't come. Call it after
 * {@link lockRelease}.
 *
 * @return Whether it was restored; `false` once it's due, when the cron trigger may be removing it.
 */
export async function restoreRelease(
    db: Client,
    releaseId: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `UPDATE releases SET delete_after = NULL WHERE id = $1 AND delete_after > now()`,
        values: [releaseId],
    });
    return (rowCount ?? 0) > 0;
}

/** Schedules a published build for deletion `grace` (a Postgres interval) from now. */
export async function scheduleBuildDeletion(
    db: Client,
    buildId: string,
    grace: string,
): Promise<void> {
    await db.query({
        text: `UPDATE release_builds SET delete_after = now() + $2::interval WHERE id = $1`,
        values: [buildId, grace],
    });
}

/** Restores a build scheduled for deletion, while its time hasn't come. @return Whether it was. */
export async function restoreBuild(
    db: Client,
    buildId: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `UPDATE release_builds SET delete_after = NULL WHERE id = $1 AND delete_after > now()`,
        values: [buildId],
    });
    return (rowCount ?? 0) > 0;
}

/**
 * Removes a draft build's row at once, with any upload of it still pending. Call it after
 * {@link lockRelease}.
 *
 * @return Whether it was removed; `false` for a published build.
 */
export async function deleteDraftBuild(
    db: Client,
    buildId: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `DELETE FROM release_builds WHERE id = $1 AND published_at IS NULL`,
        values: [buildId],
    });
    await db.query({
        text: `DELETE FROM admin.storage_uploads WHERE bucket = $1 AND starts_with(key, $2)`,
        values: [STORAGE_BUCKET, `${RELEASE_STAGING_PREFIX}${buildId}/`],
    });
    return (rowCount ?? 0) > 0;
}
// endregion

// region Purge
/** A build as the purge runner removes it: its whole row, for the audit. */
export interface DueBuildRow {
    id: string;
    release_id: string;
    file_name: string;
    cdn_path: string | null;
    published_at: string | null;
    [column: string]: unknown;
}

/** A release whose time has passed, with what removing it needs. */
export interface DueRelease {
    id: string;
    projectSlug: string;
    /** The whole `releases` row, for the audit. */
    row: Record<string, unknown>;
    builds: DueBuildRow[];
}

/**
 * Lists releases whose `delete_after` has passed, never-failed first, then by when they came due.
 */
export async function listDueReleases(
    db: Client,
    limit: number,
): Promise<DueRelease[]> {
    const { rows } = await db.query<DueRelease>({
        text: `SELECT r.id, p.slug AS "projectSlug", to_jsonb(r) AS row,
                      COALESCE((SELECT jsonb_agg(to_jsonb(bu) ORDER BY bu.display_order)
                                FROM release_builds bu WHERE bu.release_id = r.id), '[]'::jsonb) AS builds
               FROM releases r
               JOIN release_projects p ON p.id = r.project_id
               WHERE r.delete_after <= now()
               ORDER BY r.purge_failed_at NULLS FIRST, r.delete_after
               LIMIT $1`,
        values: [limit],
    });
    return rows;
}

/**
 * Removes a release's row, and with it its builds and labels, once its files are gone, but only
 * while its `delete_after` has still passed, so one restored meanwhile stays.
 *
 * @return Whether it was removed.
 */
export async function purgeReleaseRow(
    db: Client,
    releaseId: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `DELETE FROM releases WHERE id = $1 AND delete_after <= now()`,
        values: [releaseId],
    });
    return (rowCount ?? 0) > 0;
}

/** Records that removing a due release failed, which moves it behind the others next run. */
export async function markReleasePurgeFailed(
    db: Client,
    releaseId: string,
): Promise<void> {
    await db.query({
        text: `UPDATE releases SET purge_failed_at = now() WHERE id = $1`,
        values: [releaseId],
    });
}

/** A build whose time has passed on its own, in a release that stays. */
export interface DueBuild {
    id: string;
    projectSlug: string;
    row: DueBuildRow;
}

/**
 * Lists builds whose `delete_after` has passed while their release's hasn't (a due release takes
 * its builds with it), never-failed first, then by when they came due.
 */
export async function listDueBuilds(
    db: Client,
    limit: number,
): Promise<DueBuild[]> {
    const { rows } = await db.query<DueBuild>({
        text: `SELECT bu.id, p.slug AS "projectSlug", to_jsonb(bu) AS row
               FROM release_builds bu
               JOIN releases r ON r.id = bu.release_id
               JOIN release_projects p ON p.id = r.project_id
               WHERE bu.delete_after <= now()
                 AND (r.delete_after IS NULL OR r.delete_after > now())
               ORDER BY bu.purge_failed_at NULLS FIRST, bu.delete_after
               LIMIT $1`,
        values: [limit],
    });
    return rows;
}

/** Removes a due build's row once its files are gone, unless it was restored meanwhile. */
export async function purgeBuildRow(
    db: Client,
    buildId: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `DELETE FROM release_builds WHERE id = $1 AND delete_after <= now()`,
        values: [buildId],
    });
    return (rowCount ?? 0) > 0;
}

/** Records that removing a due build failed, which moves it behind the others next run. */
export async function markBuildPurgeFailed(
    db: Client,
    buildId: string,
): Promise<void> {
    await db.query({
        text: `UPDATE release_builds SET purge_failed_at = now() WHERE id = $1`,
        values: [buildId],
    });
}

/** Lists build uploads that were started and never finished in time, oldest first. */
export async function listExpiredUploads(
    db: Client,
    limit: number,
): Promise<{ id: string; key: string }[]> {
    const { rows } = await db.query<{ id: string; key: string }>({
        text: `SELECT id, key FROM admin.storage_uploads
               WHERE bucket = $1 AND starts_with(key, $2) AND expires_at <= now()
               ORDER BY expires_at
               LIMIT $3`,
        values: [STORAGE_BUCKET, RELEASE_STAGING_PREFIX, limit],
    });
    return rows;
}

/**
 * Removes an expired upload's row, so a newer upload of its key can't lose its object to the
 * cleanup: one started meanwhile has already replaced the row.
 *
 * @return Whether a verified build still points at the upload's key, whose object then stays;
 *     `null` when the row was gone or no longer expired.
 */
export async function claimExpiredUpload(
    db: Client,
    uploadId: string,
): Promise<{ verified: boolean } | null> {
    const { rows } = await db.query<{ verified: boolean }>({
        text: `DELETE FROM admin.storage_uploads u
               WHERE u.id = $1 AND u.expires_at <= now()
               RETURNING EXISTS (
                   SELECT FROM release_builds b
                   WHERE b.uploaded_at IS NOT NULL AND $2 || b.id || '/' || b.file_name = u.key
               ) AS verified`,
        values: [uploadId, RELEASE_STAGING_PREFIX],
    });
    return rows[0] ?? null;
}
// endregion
