// Thin wrappers around the storage SQL, kept next to the routes and out of the
// auth-focused lib/sql.ts. Every function takes the request's client first.
// region Imports
import type { Client } from 'pg';
import type { AccountRole } from '~/v2/admin/lib';
import type { StorageGrant, StorageLevel } from './access';
// endregion

// region Grants
/**
 * A user's own grant rows. Read only by `resolveGrants`, which decides where grants
 * come from.
 *
 * @param db The admin database client.
 * @param userId The user.
 * @return Their grants, in no particular order.
 */
export async function listUserGrants(
    db: Client,
    userId: string,
): Promise<StorageGrant[]> {
    const { rows } = await db.query<StorageGrant>({
        text: `SELECT bucket, prefix, level
               FROM admin.storage_grants
               WHERE user_id = $1`,
        values: [userId],
    });
    return rows;
}

/** One grant row, with its grantee's username, for revoking it. */
export interface GrantRow {
    id: string;
    bucket: string;
    prefix: string;
    level: StorageLevel;
    user_id: string;
    username: string;
}

/**
 * Loads one grant by id.
 *
 * @param db The admin database client.
 * @param id The grant's id; must already be a valid UUID.
 * @return The grant, or `null` when there is none.
 */
export async function getGrant(
    db: Client,
    id: string,
): Promise<GrantRow | null> {
    const { rows } = await db.query<GrantRow>({
        text: `SELECT g.id, g.bucket, g.prefix, g.level, g.user_id, u.username
               FROM admin.storage_grants g
               JOIN admin.users u ON u.id = g.user_id
               WHERE g.id = $1`,
        values: [id],
    });
    return rows[0] ?? null;
}
// endregion

// region Users
/** What the storage routes need to know about another user: a grantee, or whose usage. */
export interface StorageUser {
    id: string;
    username: string;
    display_name: string;
    role: AccountRole;
    /** `disabled_at` is set. */
    disabled: boolean;
}

/**
 * Loads a user's profile by username, without any credentials.
 *
 * @param db The admin database client.
 * @param username The username, in any case.
 * @return The user, or `null` when there is none.
 */
export async function getStorageUser(
    db: Client,
    username: string,
): Promise<StorageUser | null> {
    const { rows } = await db.query<StorageUser>({
        text: `SELECT id, username, display_name, role,
                      disabled_at IS NOT NULL AS disabled
               FROM admin.users
               WHERE username = lower($1)`,
        values: [username],
    });
    return rows[0] ?? null;
}
// endregion

// region Uploads
/** A started upload. */
export interface UploadRow {
    id: string;
    bucket: string;
    key: string;
    /** A `bigint`, which `pg` returns as a string. */
    expected_size: string;
    content_type: string;
    overwrite: boolean;
    /** Past `expires_at`. */
    expired: boolean;
}

/**
 * Loads one of the user's started uploads. Another user's upload isn't returned, so
 * it reads the same as a missing one.
 *
 * @param db The admin database client.
 * @param id The upload's id; must already be a valid UUID.
 * @param userId The signed-in user.
 * @return The upload, or `null` when the user has none with that id.
 */
export async function getUpload(
    db: Client,
    id: string,
    userId: string,
): Promise<UploadRow | null> {
    const { rows } = await db.query<UploadRow>({
        text: `SELECT id, bucket, key, expected_size, content_type, overwrite,
                      expires_at <= now() AS expired
               FROM admin.storage_uploads
               WHERE id = $1 AND user_id = $2`,
        values: [id, userId],
    });
    return rows[0] ?? null;
}
// endregion
