import type { Client } from 'pg';
import type { VerifiedApiKey } from './lib';

/** Queries the CI routes need beyond the release routes' and the key library's. */

/**
 * Whether a release is one the key may act on: in the key's project, and created by the key.
 * Another project's, a person's, another key's, and one that doesn't exist all read the same.
 */
export async function ownedRelease(
    db: Client,
    releaseId: string,
    key: Pick<VerifiedApiKey, 'id' | 'projectId'>,
): Promise<boolean> {
    const { rows } = await db.query({
        text: `SELECT 1
               FROM releases
               WHERE id = $1 AND project_id = $2 AND created_by_api_key = $3`,
        values: [releaseId, key.projectId, key.id],
    });
    return rows.length > 0;
}

/** A release found by its identity, and the key that created it. */
export interface ReleaseAt {
    id: string;
    createdByApiKey: string | null;
}

/**
 * Finds the release on a branch with a version, deleted ones included, as the unique
 * constraint sees it.
 *
 * @param version The version as stored, without its branch prefix.
 */
export async function findReleaseAt(
    db: Client,
    projectId: string,
    branchKey: string,
    version: string,
): Promise<ReleaseAt | null> {
    const { rows } = await db.query<ReleaseAt>({
        text: `SELECT id, created_by_api_key AS "createdByApiKey"
               FROM releases
               WHERE project_id = $1 AND branch_key = $2 AND version = $3`,
        values: [projectId, branchKey, version],
    });
    return rows[0] ?? null;
}

/** What a new release on a branch takes from the branch's newest one. */
export interface Carried {
    productName: string | null;
    license: string | null;
    /** Each build's label by build key. */
    labels: Record<string, string>;
}

/**
 * Loads what a CI release carries over from the newest release on its branch that isn't
 * scheduled for deletion: the product name, the license and the labels of its builds.
 *
 * @return The newest release's, or empty values when the branch has none.
 */
export async function carriedFields(
    db: Client,
    projectId: string,
    branchKey: string,
): Promise<Carried> {
    const release = await db.query<{
        id: string;
        productName: string | null;
        license: string | null;
    }>({
        text: `SELECT id, product_name AS "productName", license_name AS license
               FROM releases
               WHERE project_id = $1 AND branch_key = $2 AND delete_after IS NULL
               ORDER BY version_sort DESC
               LIMIT 1`,
        values: [projectId, branchKey],
    });
    const newest = release.rows[0];
    if (!newest) return { productName: null, license: null, labels: {} };
    const builds = await db.query<{ key: string; label: string }>({
        text: `SELECT build_key AS key, label FROM release_builds WHERE release_id = $1`,
        values: [newest.id],
    });
    return {
        productName: newest.productName,
        license: newest.license,
        labels: Object.fromEntries(builds.rows.map((b) => [b.key, b.label])),
    };
}
