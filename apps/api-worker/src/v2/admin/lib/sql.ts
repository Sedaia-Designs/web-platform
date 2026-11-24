// Thin TypeScript wrappers around the admin auth SQL.
//
// Every function takes the request's client as its first argument:
//     const db = await useAdminDatabase(c);
//     const user = await getUser(db, username);
// `closeAdminDatabase` ends the client after the response, so nothing here closes it.
// region Imports
import type { Client } from 'pg';
import {
    ELEVATION_DURATION_MINUTES,
    PRE_LOGIN_SESSION_MINUTES,
    SESSION_ABSOLUTE_LIFETIME_MINUTES,
    STALE_SESSION_RETENTION_MINUTES,
    TEMPORARY_PASSWORD_LIFETIME_MINUTES,
} from '~/v2/admin/constants.ts';
// endregion

// region Types and Transactions
/** Values of the `admin.role` enum. */
export type Role = 'root' | 'sudoer' | 'user';
/**
 * A session's sign-in stage, as stored in the `admin.stage` enum.
 *
 * ## Terms
 *
 * - **Stage:** where a request stands in sign-in. There are exactly three, numbered
 *   0 to 2, and every request is in one of them. A request's stage comes only from its
 *   session cookie and the row it points to, never from anything the client says.
 * - **Step:** a sign-in route that moves a request from one stage to another, or
 *   finishes account setup within one: the password step (`POST /login/password`),
 *   the password reset step, the passkey enrollment step and the passkey step. Steps
 *   are named, never numbered, so "stage 1" can't be mistaken for "step 1".
 * - **Stage 1 session / stage 2 session:** a session row in that stage. Prefer these
 *   over "pre-login session" and "signed-in session".
 *
 * This type holds the enum's values, so it only covers stages 1 and 2. Stage 0 has no
 * row and no value.
 *
 * | Stage | Name              | `Stage` value       | Guard                                 |
 * | ----- | ----------------- | ------------------- | ------------------------------------- |
 * | 0     | Signed out        | (no session)        | none: public routes only              |
 * | 1     | Password Verified | `password_verified` | `requireStage('password_verified')`   |
 * | 2     | Authenticated     | `authenticated`     | `requireSession()`                    |
 *
 * ## The stages
 *
 * - **Stage 0, Signed out:** no usable session. The cookie is missing or malformed, or
 *   its row is gone, revoked or past its absolute expiry. Only the public routes
 *   answer. The password step is the only way to stage 1.
 * - **Stage 1, Password Verified:** the password step succeeded. Its session lasts
 *   `PRE_LOGIN_SESSION_MINUTES` (5), and activity never extends it. It reaches only the
 *   remaining steps: password reset (`/login/password/reset`), passkey enrollment
 *   (`/login/enroll/*`) and the passkey step (`/login/passkey/*`). Password reset keeps
 *   the session in stage 1 under a new token.
 * - **Stage 2, Authenticated:** the passkey step (or passkey enrollment) succeeded.
 *   The session moves here under a new token, so a stage 1 cookie never becomes a stage 2
 *   one. It lasts `SESSION_ABSOLUTE_LIFETIME_MINUTES` (4 hours), signs out after the idle
 *   timeout, and is the only stage that reaches the app routes.
 *
 * ## Moving between stages
 *
 * Sessions only move forward: stage 0 → 1 (password step) → 2 (passkey step or passkey
 * enrollment). Revocation (including a failed `requireSession()` check), logging out or
 * running out of time drops a session to stage 0. Nothing moves a session from stage 2
 * back to stage 1. A failed passkey attempt leaves a stage 1 session where it is, so
 * the user can try again.
 *
 * Elevation (`elevated_until`, sudo) is not a stage: it is a time-limited flag on a
 * stage 2 session.
 */
export type Stage = 'password_verified' | 'authenticated';
/** Allowed values of `admin.audit_log.result`. */
export type AuditResult = 'success' | 'failure' | 'denied';

/**
 * Runs `work` inside one transaction: commits when it resolves, rolls back and
 * rethrows when it throws. Everything in `work` must use the same `db`.
 */
export async function transaction<T>(
    db: Client,
    work: () => Promise<T>,
): Promise<T> {
    await db.query('BEGIN');
    try {
        const result = await work();
        await db.query('COMMIT');
        return result;
    } catch (error) {
        await db.query('ROLLBACK');
        throw error;
    }
}
// endregion

// region Login: POST /login/password

/** An `admin.users` row as {@link getUser} returns it, with its time checks done by Postgres. */
export interface UserLogin {
    id: string;
    /** Always lowercase. */
    username: string;
    display_name: string;
    /** The encoded scrypt hash; see `hashPassword`. */
    password_hash: string;
    role: Role;
    /** The password is temporary and must be replaced before the passkey steps. */
    password_reset_required: boolean;
    /** `password_expires_at` has passed. */
    password_expired: boolean;
    /** `disabled_at` is set. */
    disabled: boolean;
    /** `locked_until` is still in the future. */
    locked: boolean;
    /** The WebAuthn user id, the same for all of the user's passkeys. */
    webauthn_user_handle: Buffer;
}

/** Looks up a user by username (case-insensitive). `null` when there is no such user. */
export async function getUser(
    db: Client,
    username: string,
): Promise<UserLogin | null> {
    const { rows } = await db.query<UserLogin>({
        text: `SELECT id, username, display_name, password_hash, role,
                      password_reset_required,
                      password_expires_at IS NOT NULL AND password_expires_at <= now() AS password_expired,
                      disabled_at IS NOT NULL AS disabled,
                      locked_until IS NOT NULL AND locked_until > now() AS locked, 
                      webauthn_user_handle

               FROM admin.users
               WHERE username = lower($1)`,
        values: [username],
    });
    return rows[0] ?? null;
}

/**
 * Records a failed login attempt for the specified user, increments the failed attempt count,
 * and sets a lock expiration time when the maximum allowed attempts is reached.
 *
 * @param db Database client used to execute the update query.
 * @param userId Identifier of the user whose failed login attempt should be recorded.
 * @param maxAttempts Maximum number of failed attempts allowed before the user is locked.
 * @param lockMinutes Number of minutes the user should remain locked after reaching the maximum attempts.
 * @return The updated failed attempt count and lock expiration time, or null if no matching user was found.
 */
export async function recordFailedLogin(
    db: Client,
    userId: string,
    maxAttempts: number,
    lockMinutes: number,
): Promise<{ failed_attempts: number; locked_until: Date | null } | null> {
    const { rows } = await db.query<{
        failed_attempts: number;
        locked_until: Date | null;
    }>({
        text: `UPDATE admin.users
               SET failed_attempts = failed_attempts + 1,
                   locked_until = CASE WHEN failed_attempts + 1 >= $2
                                       THEN now() + make_interval(mins => $3)
                                       ELSE locked_until END
               WHERE id = $1
               RETURNING failed_attempts, locked_until`,
        values: [userId, maxAttempts, lockMinutes],
    });
    return rows[0] ?? null;
}

/** Clears the failed-attempt counter and any lock after a correct password. */
export async function resetFailedLogins(
    db: Client,
    userId: string,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.users SET failed_attempts = 0, locked_until = NULL WHERE id = $1`,
        values: [userId],
    });
}

/** Creates the stage 1 (`password_verified`) session, valid for `PRE_LOGIN_SESSION_MINUTES`. */
export async function createSession(
    db: Client,
    tokenHash: Uint8Array,
    userId: string,
    ip: string | null,
    userAgent: string | null,
): Promise<void> {
    await db.query({
        text: `INSERT INTO admin.sessions (token_hash, user_id, absolute_expires_at, ip, user_agent)
               VALUES ($1, $2, now() + make_interval(mins => $5), $3::inet, $4)`,
        values: [tokenHash, userId, ip, userAgent, PRE_LOGIN_SESSION_MINUTES],
    });
}

/** Whether the user has registered at least one passkey. */
export async function hasPasskey(db: Client, userId: string): Promise<boolean> {
    const { rows } = await db.query<{ has_passkey: boolean }>({
        text: `SELECT EXISTS (SELECT 1 FROM admin.passkeys WHERE user_id = $1) AS has_passkey`,
        values: [userId],
    });
    return rows[0]?.has_passkey ?? false;
}
// endregion

// region Passkey: /login/passkey/*, /login/enroll/*, /auth/elevate/*

/**
 * Saves a WebAuthn challenge on a live session in `stage` (1 or 2; see `Stage`). Returns the session's user id,
 * or `null` when the session is missing, revoked, expired or in another stage.
 */
export async function saveChallenge(
    db: Client,
    tokenHash: Uint8Array,
    challenge: string,
    stage: Stage,
): Promise<string | null> {
    const { rows } = await db.query<{ user_id: string }>({
        text: `UPDATE admin.sessions
               SET pending_challenge = $2
               WHERE token_hash = $1
                 AND stage = $3::admin.stage
                 AND revoked_at IS NULL
                 AND absolute_expires_at > now()
               RETURNING user_id`,
        values: [tokenHash, challenge, stage],
    });
    return rows[0]?.user_id ?? null;
}

/**
 * Clears the pending challenge of a session in `stage`, so a failed verify can't be
 * retried with it. A no-op when nothing is pending or the session is in another stage.
 */
export async function clearChallenge(
    db: Client,
    tokenHash: Uint8Array,
    stage: Stage,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.sessions
               SET pending_challenge = NULL
               WHERE token_hash = $1
                 AND stage = $2::admin.stage
                 AND pending_challenge IS NOT NULL`,
        values: [tokenHash, stage],
    });
}

/** A credential as offered in `allowCredentials`. */
export interface PasskeyDescriptor {
    credential_id: string;
    transports: string[];
}

/** Lists a user's credentials for `allowCredentials`; `deviceBoundOnly` keeps only non-syncable keys. */
export async function listPasskeys(
    db: Client,
    userId: string,
    deviceBoundOnly: boolean,
): Promise<PasskeyDescriptor[]> {
    const { rows } = await db.query<PasskeyDescriptor>({
        text: `SELECT credential_id, transports
               FROM admin.passkeys
               WHERE user_id = $1
                 AND (NOT $2 OR NOT backup_eligible)`,
        values: [userId, deviceBoundOnly],
    });
    return rows;
}

/** A session's outstanding WebAuthn challenge and the user it belongs to. */
export interface PendingChallenge {
    user_id: string;
    pending_challenge: string;
    webauthn_user_handle: Buffer;
}

/** Loads a live session in `stage` that has a pending challenge, with its user's WebAuthn handle. */
export async function getPendingChallenge(
    db: Client,
    tokenHash: Uint8Array,
    stage: Stage,
): Promise<PendingChallenge | null> {
    const { rows } = await db.query<PendingChallenge>({
        text: `SELECT s.user_id, s.pending_challenge, u.webauthn_user_handle
               FROM admin.sessions s
               JOIN admin.users u ON u.id = s.user_id
               WHERE s.token_hash = $1
                 AND s.stage = $2::admin.stage
                 AND s.pending_challenge IS NOT NULL
                 AND s.revoked_at IS NULL
                 AND s.absolute_expires_at > now()
                 AND u.disabled_at IS NULL`,
        values: [tokenHash, stage],
    });
    return rows[0] ?? null;
}

/** A stored credential, as `verifyAuthenticationResponse` needs it. */
export interface Passkey {
    public_key_cose: Buffer;
    sign_count: number;
    transports: string[];
    /** The WebAuthn BE flag: a syncable key. Only keys without it can elevate. */
    backup_eligible: boolean;
}

/** Loads one of the user's credentials by id. `null` when it doesn't exist or belongs to someone else. */
export async function getPasskey(
    db: Client,
    credentialId: string,
    userId: string,
): Promise<Passkey | null> {
    // `pg` returns bigint columns as strings, so `sign_count` is converted below.
    const { rows } = await db.query<
        Omit<Passkey, 'sign_count'> & { sign_count: string }
    >({
        text: `SELECT public_key_cose, sign_count, transports, backup_eligible
               FROM admin.passkeys
               WHERE credential_id = $1 AND user_id = $2`,
        values: [credentialId, userId],
    });
    const row = rows[0];
    return row ? { ...row, sign_count: Number(row.sign_count) } : null;
}

/** Stores the credential's new signature counter after a successful verification. */
export async function updatePasskeyCounter(
    db: Client,
    credentialId: string,
    signCount: number,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.passkeys SET sign_count = $2, last_used_at = now() WHERE credential_id = $1`,
        values: [credentialId, signCount],
    });
}

/**
 * Moves a stage 1 session to stage 2 (`authenticated`) under a new token, using up the
 * challenge. `null` when the session or challenge didn't match.
 */
export async function promoteSession(
    db: Client,
    oldTokenHash: Uint8Array,
    challenge: string,
    newTokenHash: Uint8Array,
): Promise<{ user_id: string; absolute_expires_at: Date } | null> {
    const { rows } = await db.query<{
        user_id: string;
        absolute_expires_at: Date;
    }>({
        text: `UPDATE admin.sessions
               SET token_hash = $3,
                   stage = 'authenticated',
                   pending_challenge = NULL,
                   last_activity_at = now(),
                   absolute_expires_at = now() + make_interval(mins => $4)
               WHERE token_hash = $1
                 AND stage = 'password_verified'
                 AND pending_challenge = $2
                 AND revoked_at IS NULL
                 AND absolute_expires_at > now()
               RETURNING user_id, absolute_expires_at`,
        values: [
            oldTokenHash,
            challenge,
            newTokenHash,
            SESSION_ABSOLUTE_LIFETIME_MINUTES,
        ],
    });
    return rows[0] ?? null;
}
// endregion

// region Account setup: /login/password/reset, /login/enroll/verify

/**
 * Replaces a temporary password and moves the stage 1 session to a new token, still in
 * stage 1, in one transaction. Returns `false`, with nothing changed, when either update
 * matches no row.
 */
export async function replaceTemporaryPassword(
    db: Client,
    userId: string,
    passwordHash: string,
    oldTokenHash: Uint8Array,
    newTokenHash: Uint8Array,
): Promise<boolean> {
    await db.query('BEGIN');
    try {
        const user = await db.query({
            text: `UPDATE admin.users
                   SET password_hash = $2, password_reset_required = false, password_expires_at = NULL
                   WHERE id = $1 AND password_reset_required
                   RETURNING id`,
            values: [userId, passwordHash],
        });
        const session = await db.query({
            text: `UPDATE admin.sessions
                   SET token_hash = $2, absolute_expires_at = now() + make_interval(mins => $4)
                   WHERE token_hash = $1
                     AND user_id = $3
                     AND stage = 'password_verified'
                     AND revoked_at IS NULL
                   RETURNING user_id`,
            values: [
                oldTokenHash,
                newTokenHash,
                userId,
                PRE_LOGIN_SESSION_MINUTES,
            ],
        });
        if (user.rowCount !== 1 || session.rowCount !== 1) {
            await db.query('ROLLBACK');
            return false;
        }
        await db.query('COMMIT');
        return true;
    } catch (error) {
        await db.query('ROLLBACK');
        throw error;
    }
}

/** A verified registration for {@link insertPasskey}. */
export interface NewPasskey {
    credentialId: string;
    userId: string;
    publicKeyCose: Uint8Array;
    signCount: number;
    transports: string[];
    backupEligible: boolean;
    nickname: string | null;
}

/** Registers a passkey. */
export async function insertPasskey(
    db: Client,
    passkey: NewPasskey,
): Promise<void> {
    await db.query({
        text: `INSERT INTO admin.passkeys
                   (credential_id, user_id, public_key_cose, sign_count, transports, backup_eligible, nickname)
               VALUES ($1, $2, $3, $4, $5::text[], $6, $7)`,
        values: [
            passkey.credentialId,
            passkey.userId,
            passkey.publicKeyCose,
            passkey.signCount,
            passkey.transports,
            passkey.backupEligible,
            passkey.nickname,
        ],
    });
}
// endregion

// region The guard: requireSession()

/**
 * A session joined with its user, as {@link getSession} returns it. The boolean flags
 * are computed by Postgres, so they never depend on the Worker's clock.
 */
export interface SessionRow {
    user_id: string;
    username: string;
    display_name: string;
    role: Role;
    /** `revoked_at` is set. */
    revoked: boolean;
    stage: Stage;
    /** Past `absolute_expires_at`. */
    expired: boolean;
    /** No activity within the idle timeout passed to {@link getSession}. */
    idle: boolean;
    /** The user's `disabled_at` is set. */
    disabled: boolean;
    absolute_expires_at: Date;
    /** `last_activity_at` plus the idle timeout. */
    idle_expires_at: Date;
    elevated_until: Date | null;
    /** `elevated_until` is still in the future. */
    elevated: boolean;
}

/**
 * Loads a session by token hash without filtering, so the guard can check each flag in
 * order and revoke the row when one fails. `null` only when no row has that hash.
 */
export async function getSession(
    db: Client,
    tokenHash: Uint8Array,
    idleMinutes: number,
): Promise<SessionRow | null> {
    const { rows } = await db.query<SessionRow>({
        text: `SELECT s.user_id, u.username, u.display_name, u.role,
                      s.revoked_at IS NOT NULL AS revoked,
                      s.stage,
                      s.absolute_expires_at <= now() AS expired,
                      s.last_activity_at <= now() - make_interval(mins => $2) AS idle,
                      u.disabled_at IS NOT NULL AS disabled,
                      s.absolute_expires_at,
                      s.last_activity_at + make_interval(mins => $2) AS idle_expires_at,
                      s.elevated_until,
                      COALESCE(s.elevated_until > now(), false) AS elevated
               FROM admin.sessions s
               JOIN admin.users u ON u.id = s.user_id
               WHERE s.token_hash = $1`,
        values: [tokenHash, idleMinutes],
    });
    return rows[0] ?? null;
}

/** Records user activity (POST, PUT and DELETE only). Returns the new idle expiry, or `null` if revoked. */
export async function touchSession(
    db: Client,
    tokenHash: Uint8Array,
    idleMinutes: number,
): Promise<Date | null> {
    const { rows } = await db.query<{ idle_expires_at: Date }>({
        text: `UPDATE admin.sessions SET last_activity_at = now()
               WHERE token_hash = $1 AND revoked_at IS NULL
               RETURNING last_activity_at + make_interval(mins => $2) AS idle_expires_at`,
        values: [tokenHash, idleMinutes],
    });
    return rows[0]?.idle_expires_at ?? null;
}
// endregion

// region Sudo, logout and housekeeping

/** Elevates an authenticated session for `ELEVATION_DURATION_MINUTES`, using up the challenge. `null` when it didn't match. */
export async function elevateSession(
    db: Client,
    tokenHash: Uint8Array,
    challenge: string,
): Promise<Date | null> {
    const { rows } = await db.query<{ elevated_until: Date }>({
        text: `UPDATE admin.sessions
               SET elevated_until = now() + make_interval(mins => $3), pending_challenge = NULL
               WHERE token_hash = $1
                 AND stage = 'authenticated'
                 AND pending_challenge = $2
                 AND revoked_at IS NULL
               RETURNING elevated_until`,
        values: [tokenHash, challenge, ELEVATION_DURATION_MINUTES],
    });
    return rows[0]?.elevated_until ?? null;
}

/**
 * Confirms an authenticated session for its next minor destructive action,
 * after the user re-entered their password (`/auth/check`). `false` when the session
 * is missing, revoked, expired or in stage 1.
 */
export async function confirmDanger(
    db: Client,
    tokenHash: Uint8Array,
): Promise<boolean> {
    const result = await db.query({
        text: `UPDATE admin.sessions
               SET danger_confirmed = true
               WHERE token_hash = $1
                 AND stage = 'authenticated'
                 AND revoked_at IS NULL
                 AND absolute_expires_at > now()`,
        values: [tokenHash],
    });
    return result.rowCount === 1;
}

/**
 * Uses up a session's danger confirmation in one atomic step. `true` when
 * it was set (and is now cleared), `false` when there was none to use.
 */
export async function consumeDanger(
    db: Client,
    tokenHash: Uint8Array,
): Promise<boolean> {
    const result = await db.query({
        text: `UPDATE admin.sessions
               SET danger_confirmed = false
               WHERE token_hash = $1
                 AND danger_confirmed
                 AND revoked_at IS NULL`,
        values: [tokenHash],
    });
    return result.rowCount === 1;
}

/** Revokes one session (logout, or a session the guard rejected). */
export async function revokeSession(
    db: Client,
    tokenHash: Uint8Array,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.sessions SET revoked_at = now()
               WHERE token_hash = $1 AND revoked_at IS NULL`,
        values: [tokenHash],
    });
}

/** Revokes every other live session of the user, keeping `currentTokenHash` signed in. Returns how many. */
export async function revokeOtherSessions(
    db: Client,
    userId: string,
    currentTokenHash: Uint8Array,
): Promise<number> {
    const result = await db.query({
        text: `UPDATE admin.sessions SET revoked_at = now()
               WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2`,
        values: [userId, currentTokenHash],
    });
    return result.rowCount ?? 0;
}

/** One `admin.audit_log` row, as {@link writeAudit} inserts it. */
export interface AuditEntry {
    userId: string | null;
    username: string | null;
    /** Dotted lowercase name such as `auth.login`; the table rejects anything else. */
    action: string;
    result: AuditResult;
    ip: string | null;
    userAgent: string | null;
    details?: Record<string, unknown>;
}

/** Writes an audit log entry. */
export async function writeAudit(db: Client, entry: AuditEntry): Promise<void> {
    await db.query({
        text: `INSERT INTO admin.audit_log (user_id, username, action, result, ip, user_agent, details)
               VALUES ($1, $2, $3, $4, $5::inet, $6, $7::jsonb)`,
        values: [
            entry.userId,
            entry.username,
            entry.action,
            entry.result,
            entry.ip,
            entry.userAgent,
            JSON.stringify(entry.details ?? {}),
        ],
    });
}

/** A new account for {@link createUser}. Root can't be created this way. */
export interface NewUser {
    username: string;
    displayName: string;
    temporaryPasswordHash: string;
    role: Exclude<Role, 'root'>;
    /** 64 random bytes. */
    webauthnUserHandle: Uint8Array;
}

/** Creates an account whose temporary password lasts `TEMPORARY_PASSWORD_LIFETIME_MINUTES`. Returns the new user id. */
export async function createUser(db: Client, user: NewUser): Promise<string> {
    const { rows } = await db.query<{ id: string }>({
        text: `INSERT INTO admin.users
                   (username, display_name, password_hash, role, webauthn_user_handle, password_expires_at)
               VALUES (lower($1), $2, $3, $4::admin.role, $5, now() + make_interval(mins => $6))
               RETURNING id`,
        values: [
            user.username,
            user.displayName,
            user.temporaryPasswordHash,
            user.role,
            user.webauthnUserHandle,
            TEMPORARY_PASSWORD_LIFETIME_MINUTES,
        ],
    });
    return rows[0]!.id;
}

/** Deletes sessions that expired or were revoked over `STALE_SESSION_RETENTION_MINUTES` ago. Returns how many. */
export async function deleteStaleSessions(db: Client): Promise<number> {
    const result = await db.query({
        text: `DELETE FROM admin.sessions
               WHERE absolute_expires_at < now() - make_interval(mins => $1)
                  OR revoked_at < now() - make_interval(mins => $1)`,
        values: [STALE_SESSION_RETENTION_MINUTES],
    });
    return result.rowCount ?? 0;
}
// endregion
