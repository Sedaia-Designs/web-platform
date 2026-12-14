// region Imports
import type { Client } from 'pg';
import type { ApiKeyScope, ApiKeySummary } from '../types';
// endregion

/**
 * Queries for a project's CI API keys (`admin.api_keys`). None selects `secret_hash`: the hash
 * goes in on insert and is read back only by the key check in `v2/ci/lib`. Dates arrive as
 * strings, built as JSON in Postgres like the rest of the release queries; the route adds the
 * status (see status.ts).
 */

/** A key as the queries return it, before its status is computed. */
export type ApiKeyData = Omit<ApiKeySummary, 'status'>;

/** One key row `k` as an {@link ApiKeyData}, up to its `WHERE`. */
const keySelect = `SELECT jsonb_build_object(
                   'id', k.id,
                   'name', k.name,
                   'scope', k.scope,
                   'branches', to_jsonb(k.branches),
                   'createdBy', cu.username,
                   'createdAt', k.created_at,
                   'expiresAt', k.expires_at,
                   'lastUsedAt', k.last_used_at,
                   'lastUsedIp', host(k.last_used_ip),
                   'revokedAt', k.revoked_at,
                   'revokedBy', ru.username
               ) AS key
               FROM admin.api_keys k
               LEFT JOIN admin.users cu ON cu.id = k.created_by
               LEFT JOIN admin.users ru ON ru.id = k.revoked_by`;

/** A project's keys, newest first. */
export async function listKeys(
    db: Client,
    projectId: string,
): Promise<ApiKeyData[]> {
    const { rows } = await db.query<{ key: ApiKeyData }>({
        text: `${keySelect}
               WHERE k.project_id = $1
               ORDER BY k.created_at DESC, k.id`,
        values: [projectId],
    });
    return rows.map((row) => row.key);
}

/** One key of a project. `null` when no key of that project has the id. */
export async function getKey(
    db: Client,
    projectId: string,
    keyId: string,
): Promise<ApiKeyData | null> {
    const { rows } = await db.query<{ key: ApiKeyData }>({
        text: `${keySelect}
               WHERE k.project_id = $1 AND k.id = $2`,
        values: [projectId, keyId],
    });
    return rows[0]?.key ?? null;
}

/** The branch keys of a project. */
export async function projectBranchKeys(
    db: Client,
    projectId: string,
): Promise<string[]> {
    const { rows } = await db.query<{ branch_key: string }>({
        text: `SELECT branch_key FROM release_branches
               WHERE project_id = $1
               ORDER BY display_order`,
        values: [projectId],
    });
    return rows.map((row) => row.branch_key);
}

/** What a new key is made from. */
export interface NewKey {
    projectId: string;
    name: string;
    scope: ApiKeyScope;
    branches: string[];
    expiresInDays: number;
    createdBy: string;
    lookup: string;
    hash: Uint8Array;
}

/**
 * Adds a key, expiring `expiresInDays` days from now.
 *
 * @return The new key's id, or `null` when the project already has a key with that name.
 */
export async function insertKey(
    db: Client,
    key: NewKey,
): Promise<string | null> {
    const { rows } = await db.query<{ id: string }>({
        text: `INSERT INTO admin.api_keys
                   (lookup, secret_hash, project_id, name, scope, branches, created_by, expires_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(days => $8))
               ON CONFLICT (project_id, name) DO NOTHING
               RETURNING id`,
        values: [
            key.lookup,
            key.hash,
            key.projectId,
            key.name,
            key.scope,
            key.branches,
            key.createdBy,
            key.expiresInDays,
        ],
    });
    return rows[0]?.id ?? null;
}

/**
 * Revokes a key of the project, unless it already is.
 *
 * @return Whether the key was revoked now; `false` when it already was (or doesn't exist).
 */
export async function revokeKey(
    db: Client,
    projectId: string,
    keyId: string,
    revokedBy: string,
): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `UPDATE admin.api_keys
               SET revoked_at = now(), revoked_by = $3
               WHERE project_id = $1 AND id = $2 AND revoked_at IS NULL`,
        values: [projectId, keyId, revokedBy],
    });
    return rowCount === 1;
}
