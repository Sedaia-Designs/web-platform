// The SQL behind /v2/admin/users. `createUser` is in lib/sql.ts.
//
// The writes that belong together are run by the routes inside one `transaction`, so
// `now()` is the same time in each of them.
import type { Client } from 'pg';
import type { AccountRole } from '@sedaia/types/database';
import type { AdminInviteState } from '@sedaia/types/api/v2/responses';
import { TEMPORARY_PASSWORD_LIFETIME_MINUTES } from '~/v2/admin/constants.ts';

/** One account and its latest invite, as `listUsers` returns it. */
export interface AdminUserRow {
    id: string;
    username: string;
    display_name: string;
    email: string | null;
    role: AccountRole;
    avatar_key: string | null;
    disabled: boolean;
    created_at: Date;
    has_passkey: boolean;
    invite_state: AdminInviteState;
    /** `null` only when `invite_state` is `'none'`. */
    invite_expires_at: Date | null;
}

/** The account an action is aimed at, as `lockTargetUser` returns it. */
export interface TargetUserRow {
    id: string;
    username: string;
    email: string | null;
    role: AccountRole;
    disabled: boolean;
    password_reset_required: boolean;
    has_passkey: boolean;
}

/**
 * Lists every account by username with its latest invite, or only the account `userId`.
 * An invite past `expires_at` that was neither used nor revoked is `'expired'`.
 */
export async function listUsers(
    db: Client,
    userId: string | null = null,
): Promise<AdminUserRow[]> {
    const { rows } = await db.query<AdminUserRow>({
        text: `SELECT u.id, u.username, u.display_name, u.email, u.role, u.avatar_key,
                      u.disabled_at IS NOT NULL AS disabled,
                      u.created_at,
                      EXISTS (SELECT 1 FROM admin.passkeys p WHERE p.user_id = u.id) AS has_passkey,
                      CASE WHEN i.id IS NULL THEN 'none'
                           WHEN i.used_at IS NOT NULL THEN 'used'
                           WHEN i.revoked_at IS NOT NULL THEN 'revoked'
                           WHEN i.expires_at <= now() THEN 'expired'
                           ELSE 'open'
                      END AS invite_state,
                      i.expires_at AS invite_expires_at
               FROM admin.users u
               LEFT JOIN LATERAL (
                   SELECT id, used_at, revoked_at, expires_at
                   FROM admin.invites
                   WHERE user_id = u.id
                   ORDER BY created_at DESC, (used_at IS NULL AND revoked_at IS NULL) DESC
                   LIMIT 1
               ) i ON true
               WHERE $1::uuid IS NULL OR u.id = $1::uuid
               ORDER BY u.username`,
        values: [userId],
    });
    return rows;
}

/**
 * Loads an account and locks its row until the transaction ends, so two actions on it
 * can't interleave. `null` when there is no such account. Call it inside `transaction`.
 */
export async function lockTargetUser(
    db: Client,
    userId: string,
): Promise<TargetUserRow | null> {
    const { rows } = await db.query<TargetUserRow>({
        text: `SELECT u.id, u.username, u.email, u.role,
                      u.disabled_at IS NOT NULL AS disabled,
                      u.password_reset_required,
                      EXISTS (SELECT 1 FROM admin.passkeys p WHERE p.user_id = u.id) AS has_passkey
               FROM admin.users u
               WHERE u.id = $1
               FOR UPDATE OF u`,
        values: [userId],
    });
    return rows[0] ?? null;
}

/**
 * Stores an invite that lasts `TEMPORARY_PASSWORD_LIFETIME_MINUTES` and answers when it
 * expires. The account must have no open invite; see `revokeOpenInvite`.
 *
 * @param tokenHash SHA-256 of the invite's token. The token itself is never stored.
 */
export async function insertInvite(
    db: Client,
    tokenHash: Uint8Array,
    userId: string,
    invitedBy: string,
): Promise<Date> {
    const { rows } = await db.query<{ expires_at: Date }>({
        text: `INSERT INTO admin.invites (token_hash, user_id, invited_by, expires_at)
               VALUES ($1, $2, $3, now() + make_interval(mins => $4))
               RETURNING expires_at`,
        values: [
            tokenHash,
            userId,
            invitedBy,
            TEMPORARY_PASSWORD_LIFETIME_MINUTES,
        ],
    });
    return rows[0]!.expires_at;
}

/** Revokes the account's open (unused and unrevoked) invite. `false` when it has none. */
export async function revokeOpenInvite(
    db: Client,
    userId: string,
): Promise<boolean> {
    const result = await db.query({
        text: `UPDATE admin.invites SET revoked_at = now()
               WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
        values: [userId],
    });
    return result.rowCount === 1;
}

/** Moves an unset account's temporary password expiry, to match a new invite's. */
export async function extendTemporaryPassword(
    db: Client,
    userId: string,
    expiresAt: Date,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.users SET password_expires_at = $2
               WHERE id = $1 AND password_reset_required`,
        values: [userId, expiresAt],
    });
}

/** Sets or clears `disabled_at`. Disabling a disabled account keeps the first time. */
export async function setUserDisabled(
    db: Client,
    userId: string,
    disabled: boolean,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.users
               SET disabled_at = CASE WHEN $2 THEN COALESCE(disabled_at, now()) END
               WHERE id = $1`,
        values: [userId, disabled],
    });
}

/** Revokes all of the account's sessions. Returns how many. */
export async function revokeUserSessions(
    db: Client,
    userId: string,
): Promise<number> {
    const result = await db.query({
        text: `UPDATE admin.sessions SET revoked_at = now()
               WHERE user_id = $1 AND revoked_at IS NULL`,
        values: [userId],
    });
    return result.rowCount ?? 0;
}
