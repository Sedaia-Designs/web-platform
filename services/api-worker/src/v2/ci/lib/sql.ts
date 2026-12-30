import type { Client } from 'pg';
import { LAST_USED_INTERVAL } from './constants';

/**
 * Queries for CI API keys (`admin.api_keys`) that the key check needs. Only the columns
 * the check uses are read.
 */

/** What `requireApiKey` needs to know about a key's row. */
export interface ApiKeyRow {
    id: string;
    /** SHA-256 of the whole token. Never leaves the library. */
    secretHash: Uint8Array;
    projectId: string;
    name: string;
    scope: 'draft' | 'publish';
    /** Branch keys the key may write; empty means every branch. */
    branches: string[];
    expiresAt: Date;
    revokedAt: Date | null;
}

/**
 * Finds a key by the lookup part of its token.
 *
 * @param db The admin database client.
 * @param lookup The 12 character lookup from a parsed token.
 * @return The row, or `null` when no key has that lookup.
 */
export async function findApiKey(
    db: Client,
    lookup: string,
): Promise<ApiKeyRow | null> {
    const { rows } = await db.query<ApiKeyRow>({
        text: `SELECT id,
                      secret_hash AS "secretHash",
                      project_id AS "projectId",
                      name,
                      scope,
                      branches,
                      expires_at AS "expiresAt",
                      revoked_at AS "revokedAt"
               FROM admin.api_keys
               WHERE lookup = $1`,
        values: [lookup],
    });
    return rows[0] ?? null;
}

/**
 * Records that a key was used, at most once a minute: a key used within the last minute
 * is left as it is.
 *
 * @param db The admin database client.
 * @param id The key's id.
 * @param ip The client IP, or `null` when unknown.
 */
export async function touchApiKey(
    db: Client,
    id: string,
    ip: string | null,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.api_keys
               SET last_used_at = now(), last_used_ip = $2::inet
               WHERE id = $1
                 AND (last_used_at IS NULL
                      OR last_used_at < now() - interval '${LAST_USED_INTERVAL}')`,
        values: [id, ip],
    });
}

/**
 * Finds a project's slug from its id, for the key's audit username.
 *
 * @param db The admin database client.
 * @param projectId The project's id.
 * @return The slug, or `null` when there is no such project.
 */
export async function getProjectSlug(
    db: Client,
    projectId: string,
): Promise<string | null> {
    const { rows } = await db.query<{ slug: string }>({
        text: `SELECT slug FROM release_projects WHERE id = $1`,
        values: [projectId],
    });
    return rows[0]?.slug ?? null;
}
