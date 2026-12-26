// Thin TypeScript wrappers around the admin auth SQL.
//
// Every function takes the request's client as its first argument:
//     const db = await useAdminDatabase(c);
//     const user = await getUser(db, username);
// `closeAdminDatabase` ends the client after the response, so nothing here closes it.
// region Imports
import type { Client } from 'pg';
import type {
    AccountRow,
    AccountSessionRow,
    AuditEntry,
    AuditResult,
    NewPasskey,
    NewUser,
    Passkey,
    PasskeyDescriptor,
    PasskeySummaryRow,
    PendingChallenge,
    AccountRole,
    SessionRow,
    Stage,
    UserLogin,
} from '@sedaia/types/database';
import {
    ELEVATION_DURATION_MINUTES,
    PRE_LOGIN_SESSION_MINUTES,
    SESSION_ABSOLUTE_LIFETIME_MINUTES,
    STALE_SESSION_RETENTION_MINUTES,
    TEMPORARY_PASSWORD_LIFETIME_MINUTES,
} from '~/v2/admin/constants.ts';
// endregion

// region Types and Transactions
export type {
    AccountRow,
    AccountSessionRow,
    AuditEntry,
    AuditResult,
    NewPasskey,
    NewUser,
    Passkey,
    PasskeyDescriptor,
    PasskeySummaryRow,
    PendingChallenge,
    AccountRole,
    SessionRow,
    Stage,
    UserLogin,
};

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
 * Records a failed login attempt for the specified user, and locks the account when it reaches
 * `maxAttempts` failures within `windowMinutes`. A failure more than `windowMinutes` after the
 * previous one starts the count again at 1, so one wrong password every few minutes can't keep
 * renewing a lock.
 *
 * @param db Database client used to execute the update query.
 * @param userId Identifier of the user whose failed login attempt should be recorded.
 * @param maxAttempts Maximum number of failed attempts allowed before the user is locked.
 * @param lockMinutes Number of minutes the user should remain locked after reaching the maximum attempts.
 * @param windowMinutes How long a failure counts towards the lock.
 * @return The updated failed attempt count and lock expiration time, or null if no matching user was found.
 */
export async function recordFailedLogin(
    db: Client,
    userId: string,
    maxAttempts: number,
    lockMinutes: number,
    windowMinutes: number,
): Promise<{ failed_attempts: number; locked_until: Date | null } | null> {
    // SET reads the row as it was, so the new count is spelled out in both places
    const attempts = `CASE WHEN last_failed_at IS NULL
                                OR last_failed_at <= now() - make_interval(mins => $4)
                           THEN 1
                           ELSE failed_attempts + 1 END`;
    const { rows } = await db.query<{
        failed_attempts: number;
        locked_until: Date | null;
    }>({
        text: `UPDATE admin.users
               SET failed_attempts = ${attempts},
                   last_failed_at = now(),
                   locked_until = CASE WHEN ${attempts} >= $2
                                       THEN now() + make_interval(mins => $3)
                                       ELSE locked_until END
               WHERE id = $1
               RETURNING failed_attempts, locked_until`,
        values: [userId, maxAttempts, lockMinutes, windowMinutes],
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

// region Invite: POST /login/invite

/** An invite and the state of its account, as `lockInvite` returns it. */
export interface LockedInvite {
    id: string;
    user_id: string;
    username: string;
    used: boolean;
    revoked: boolean;
    expired: boolean;
    disabled: boolean;
    password_reset_required: boolean;
    has_passkey: boolean;
}

/**
 * Loads the invite with this token hash and locks it and its account until the transaction
 * ends, so it can only be accepted once. `null` when there is no such invite. Call it inside
 * `transaction`.
 */
export async function lockInvite(
    db: Client,
    tokenHash: Uint8Array,
): Promise<LockedInvite | null> {
    // The account first, then the invite: the order the users routes lock them in, so an
    // accept racing a disable, resend or revoke waits for it instead of deadlocking
    await db.query({
        text: `SELECT u.id
               FROM admin.users u
               JOIN admin.invites i ON i.user_id = u.id
               WHERE i.token_hash = $1
               FOR UPDATE OF u`,
        values: [tokenHash],
    });
    // A second statement, so it sees what committed while the first one waited
    const { rows } = await db.query<LockedInvite>({
        text: `SELECT i.id, i.user_id, u.username,
                      i.used_at IS NOT NULL AS used,
                      i.revoked_at IS NOT NULL AS revoked,
                      i.expires_at <= now() AS expired,
                      u.disabled_at IS NOT NULL AS disabled,
                      u.password_reset_required,
                      EXISTS (SELECT 1 FROM admin.passkeys p WHERE p.user_id = u.id) AS has_passkey
               FROM admin.invites i
               JOIN admin.users u ON u.id = i.user_id
               WHERE i.token_hash = $1
               FOR UPDATE OF i`,
        values: [tokenHash],
    });
    return rows[0] ?? null;
}

/** Uses up an invite. */
export async function markInviteUsed(
    db: Client,
    inviteId: string,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.invites SET used_at = now() WHERE id = $1`,
        values: [inviteId],
    });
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
 * Loads a session by token hash without filtering, so the guard can check each flag in
 * order and revoke the row when one fails. `null` only when no row has that hash.
 */
export async function getSession(
    db: Client,
    tokenHash: Uint8Array,
    idleMinutes: number,
): Promise<SessionRow | null> {
    const { rows } = await db.query<SessionRow>({
        text: `SELECT s.user_id, u.username, u.display_name, u.role, u.avatar_key,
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

// region Account: /account/*

/** The columns of a passkey the account page lists, for `listAccountPasskeys` and its kin. */
const PASSKEY_SUMMARY_COLUMNS = `credential_id, nickname, transports, backup_eligible, created_at, last_used_at`;

/**
 * A session's id on the account page: the first 32 hex digits of SHA-256 over its token hash.
 * Stable for the session's token, and tells nothing about the hash it came from.
 * `sessionPublicId` in tokens.ts computes the same id in JS.
 */
export const SESSION_ID_SQL = `substr(encode(sha256(token_hash), 'hex'), 1, 32)`;

/**
 * An {@link AccountRow}'s columns, from `admin.users`, with its pending email change. Usable in a
 * `RETURNING` too.
 */
const ACCOUNT_COLUMNS = `username, display_name, email, role, avatar_key, created_at,
    (SELECT ec.email FROM admin.email_changes ec WHERE ec.user_id = users.id) AS pending_email,
    (SELECT ec.expires_at FROM admin.email_changes ec WHERE ec.user_id = users.id)
        AS pending_email_expires_at`;

/** Loads the user's own profile by id. `null` when the user is gone. */
export async function getAccount(
    db: Client,
    userId: string,
): Promise<AccountRow | null> {
    const { rows } = await db.query<AccountRow>({
        text: `SELECT ${ACCOUNT_COLUMNS}
               FROM admin.users
               WHERE id = $1`,
        values: [userId],
    });
    return rows[0] ?? null;
}

/** Who a security notice about an account goes to. */
export interface NoticeRecipient {
    username: string;
    /** `null` for an account without one, such as root. */
    email: string | null;
}

/** Loads where the user's security notices go. `null` when the user is gone. */
export async function getNoticeRecipient(
    db: Client,
    userId: string,
): Promise<NoticeRecipient | null> {
    const { rows } = await db.query<NoticeRecipient>({
        text: `SELECT username, email FROM admin.users WHERE id = $1`,
        values: [userId],
    });
    return rows[0] ?? null;
}

/**
 * Like {@link getNoticeRecipient}, and locks the user's row until the transaction ends, so two
 * email changes can't both read the same old address. Call it inside `transaction`.
 */
export async function lockNoticeRecipient(
    db: Client,
    userId: string,
): Promise<NoticeRecipient | null> {
    const { rows } = await db.query<NoticeRecipient>({
        text: `SELECT username, email FROM admin.users WHERE id = $1 FOR UPDATE`,
        values: [userId],
    });
    return rows[0] ?? null;
}

/** Whether another account than `userId` has the address. */
export async function emailTaken(
    db: Client,
    email: string,
    userId: string,
): Promise<boolean> {
    const { rows } = await db.query({
        text: `SELECT 1 FROM admin.users WHERE email = $1 AND id <> $2`,
        values: [email, userId],
    });
    return rows.length > 0;
}

/**
 * Stores the user's new address, already lowercased, until the link emailed to it is opened,
 * replacing any change already waiting. Call it after {@link lockNoticeRecipient}.
 *
 * @param tokenHash The hash of the link's token.
 * @param lifetimeMinutes How long the link works.
 * @return When the link expires.
 */
export async function startEmailChange(
    db: Client,
    userId: string,
    email: string,
    tokenHash: Uint8Array,
    lifetimeMinutes: number,
): Promise<Date> {
    const { rows } = await db.query<{ expires_at: Date }>({
        text: `INSERT INTO admin.email_changes (user_id, token_hash, email, created_at, expires_at)
               VALUES ($1, $2, $3, now(), now() + make_interval(mins => $4))
               ON CONFLICT (user_id) DO UPDATE
                   SET token_hash = EXCLUDED.token_hash,
                       email = EXCLUDED.email,
                       created_at = EXCLUDED.created_at,
                       expires_at = EXCLUDED.expires_at
               RETURNING expires_at`,
        values: [userId, tokenHash, email, lifetimeMinutes],
    });
    return rows[0]!.expires_at;
}

/** Drops the user's pending email change. Whether there was one. */
export async function cancelEmailChange(
    db: Client,
    userId: string,
): Promise<boolean> {
    const result = await db.query({
        text: `DELETE FROM admin.email_changes WHERE user_id = $1`,
        values: [userId],
    });
    return (result.rowCount ?? 0) > 0;
}

/** A pending email change and its account, as {@link lockEmailChange} returns it. */
export interface LockedEmailChange {
    user_id: string;
    username: string;
    /** The address being confirmed. */
    email: string;
    /** The address it replaces, or `null` for an account that had none. */
    old_email: string | null;
    expired: boolean;
    disabled: boolean;
}

/**
 * Loads the pending change with this token hash and locks it and its account until the
 * transaction ends, so it can only be confirmed once. `null` when there is none. Call it inside
 * `transaction`.
 */
export async function lockEmailChange(
    db: Client,
    tokenHash: Uint8Array,
): Promise<LockedEmailChange | null> {
    // The account first, then the change, the order the account route locks them in
    await db.query({
        text: `SELECT u.id
               FROM admin.users u
               JOIN admin.email_changes ec ON ec.user_id = u.id
               WHERE ec.token_hash = $1
               FOR UPDATE OF u`,
        values: [tokenHash],
    });
    // A second statement, so it sees what committed while the first one waited
    const { rows } = await db.query<LockedEmailChange>({
        text: `SELECT ec.user_id, u.username, ec.email, u.email AS old_email,
                      ec.expires_at <= now() AS expired,
                      u.disabled_at IS NOT NULL AS disabled
               FROM admin.email_changes ec
               JOIN admin.users u ON u.id = ec.user_id
               WHERE ec.token_hash = $1
               FOR UPDATE OF ec`,
        values: [tokenHash],
    });
    return rows[0] ?? null;
}

/**
 * Switches the user to the confirmed address and drops the pending change. Call it after
 * {@link lockEmailChange}.
 *
 * @throws DatabaseError A unique violation (`users_email_key`) when another account took the
 *     address meanwhile.
 */
export async function finishEmailChange(
    db: Client,
    userId: string,
    email: string,
): Promise<void> {
    await db.query({
        text: `UPDATE admin.users SET email = $2 WHERE id = $1`,
        values: [userId, email],
    });
    await cancelEmailChange(db, userId);
}

/** Deletes pending email changes whose link has expired. Returns how many. */
export async function deleteExpiredEmailChanges(db: Client): Promise<number> {
    const result = await db.query(
        `DELETE FROM admin.email_changes WHERE expires_at <= now()`,
    );
    return result.rowCount ?? 0;
}

/** Sets the user's display name and answers the updated profile, or `null` when the user is gone. */
export async function updateDisplayName(
    db: Client,
    userId: string,
    displayName: string,
): Promise<AccountRow | null> {
    const { rows } = await db.query<AccountRow>({
        text: `UPDATE admin.users SET display_name = $2
               WHERE id = $1
               RETURNING ${ACCOUNT_COLUMNS}`,
        values: [userId, displayName],
    });
    return rows[0] ?? null;
}

/**
 * Sets or clears the user's profile picture. Answers the key it replaced, `null` when there was
 * none, so the caller can delete that file from the bucket once this commits; `undefined` when the
 * user is gone.
 *
 * @param key From `avatarKey`, for this user; `null` removes the picture.
 * @throws A check violation on `users_avatar_key_format` for a key of another shape or user.
 */
export async function setAvatarKey(
    db: Client,
    userId: string,
    key: string | null,
): Promise<string | null | undefined> {
    const { rows } = await db.query<{ previous: string | null }>({
        text: `UPDATE admin.users u SET avatar_key = $2
               FROM (SELECT id, avatar_key FROM admin.users WHERE id = $1 FOR UPDATE) old
               WHERE u.id = old.id
               RETURNING old.avatar_key AS previous`,
        values: [userId, key],
    });
    return rows[0]?.previous;
}

/**
 * Replaces a signed-in user's password. `false` when no row matched: the user is gone, or has a
 * temporary password, which only `replaceTemporaryPassword` may replace.
 */
export async function changePassword(
    db: Client,
    userId: string,
    passwordHash: string,
): Promise<boolean> {
    const result = await db.query({
        text: `UPDATE admin.users SET password_hash = $2
               WHERE id = $1 AND NOT password_reset_required`,
        values: [userId, passwordHash],
    });
    return result.rowCount === 1;
}

/**
 * Moves a live stage 2 session to a new token, keeping its expiry times and elevation. Answers
 * its absolute expiry, for the new cookie, or `null` when the session is no longer live.
 */
export async function rotateSessionToken(
    db: Client,
    oldTokenHash: Uint8Array,
    newTokenHash: Uint8Array,
): Promise<Date | null> {
    const { rows } = await db.query<{ absolute_expires_at: Date }>({
        text: `UPDATE admin.sessions SET token_hash = $2
               WHERE token_hash = $1
                 AND stage = 'authenticated'
                 AND revoked_at IS NULL
                 AND absolute_expires_at > now()
               RETURNING absolute_expires_at`,
        values: [oldTokenHash, newTokenHash],
    });
    return rows[0]?.absolute_expires_at ?? null;
}

/** Lists the user's passkeys for the account page, oldest first. */
export async function listAccountPasskeys(
    db: Client,
    userId: string,
): Promise<PasskeySummaryRow[]> {
    const { rows } = await db.query<PasskeySummaryRow>({
        text: `SELECT ${PASSKEY_SUMMARY_COLUMNS}
               FROM admin.passkeys
               WHERE user_id = $1
               ORDER BY created_at, credential_id`,
        values: [userId],
    });
    return rows;
}

/** Loads one of the user's passkeys for the account page. `null` when it isn't theirs or is gone. */
export async function getAccountPasskey(
    db: Client,
    userId: string,
    credentialId: string,
): Promise<PasskeySummaryRow | null> {
    const { rows } = await db.query<PasskeySummaryRow>({
        text: `SELECT ${PASSKEY_SUMMARY_COLUMNS}
               FROM admin.passkeys
               WHERE user_id = $1 AND credential_id = $2`,
        values: [userId, credentialId],
    });
    return rows[0] ?? null;
}

/** Renames one of the user's passkeys (`null` clears the name). `null` when it isn't theirs. */
export async function renamePasskey(
    db: Client,
    userId: string,
    credentialId: string,
    nickname: string | null,
): Promise<PasskeySummaryRow | null> {
    const { rows } = await db.query<PasskeySummaryRow>({
        text: `UPDATE admin.passkeys SET nickname = $3
               WHERE user_id = $1 AND credential_id = $2
               RETURNING ${PASSKEY_SUMMARY_COLUMNS}`,
        values: [userId, credentialId, nickname],
    });
    return rows[0] ?? null;
}

/**
 * Locks the user's passkeys until the transaction ends and answers them, so a removal can check
 * what would be left without a concurrent removal changing it. Call it inside `transaction`.
 */
export async function lockAccountPasskeys(
    db: Client,
    userId: string,
): Promise<Pick<PasskeySummaryRow, 'credential_id' | 'backup_eligible'>[]> {
    const { rows } = await db.query<
        Pick<PasskeySummaryRow, 'credential_id' | 'backup_eligible'>
    >({
        text: `SELECT credential_id, backup_eligible
               FROM admin.passkeys
               WHERE user_id = $1
               FOR UPDATE`,
        values: [userId],
    });
    return rows;
}

/** Deletes one of the user's passkeys. `false` when it isn't theirs or is already gone. */
export async function deletePasskey(
    db: Client,
    userId: string,
    credentialId: string,
): Promise<boolean> {
    const result = await db.query({
        text: `DELETE FROM admin.passkeys WHERE user_id = $1 AND credential_id = $2`,
        values: [userId, credentialId],
    });
    return result.rowCount === 1;
}

/**
 * Uses up a stage 2 session's pending challenge when it is still `challenge`. `false` when
 * another request used or replaced it first, or the session is no longer live.
 */
export async function consumeChallenge(
    db: Client,
    tokenHash: Uint8Array,
    challenge: string,
): Promise<boolean> {
    const result = await db.query({
        text: `UPDATE admin.sessions SET pending_challenge = NULL
               WHERE token_hash = $1
                 AND stage = 'authenticated'
                 AND pending_challenge = $2
                 AND revoked_at IS NULL
                 AND absolute_expires_at > now()`,
        values: [tokenHash, challenge],
    });
    return result.rowCount === 1;
}

/**
 * Lists the user's live stage 2 sessions, most recently active first, marking the one whose hash
 * is `currentTokenHash`. Sessions past their absolute or idle expiry are left out.
 */
export async function listAccountSessions(
    db: Client,
    userId: string,
    currentTokenHash: Uint8Array,
    idleMinutes: number,
): Promise<AccountSessionRow[]> {
    const { rows } = await db.query<AccountSessionRow>({
        text: `SELECT ${SESSION_ID_SQL} AS id,
                      token_hash = $2 AS current,
                      created_at, last_activity_at,
                      host(ip) AS ip, user_agent
               FROM admin.sessions
               WHERE user_id = $1
                 AND stage = 'authenticated'
                 AND revoked_at IS NULL
                 AND absolute_expires_at > now()
                 AND last_activity_at > now() - make_interval(mins => $3)
               ORDER BY last_activity_at DESC`,
        values: [userId, currentTokenHash, idleMinutes],
    });
    return rows;
}

/**
 * Revokes one of the user's other live sessions by its account page id. `false` when no live
 * session of theirs has that id, or it is `currentTokenHash`'s, which only logout ends.
 */
export async function revokeAccountSession(
    db: Client,
    userId: string,
    sessionId: string,
    currentTokenHash: Uint8Array,
): Promise<boolean> {
    const result = await db.query({
        text: `UPDATE admin.sessions SET revoked_at = now()
               WHERE user_id = $1
                 AND ${SESSION_ID_SQL} = $2
                 AND token_hash <> $3
                 AND revoked_at IS NULL`,
        values: [userId, sessionId, currentTokenHash],
    });
    return result.rowCount === 1;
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

/** Writes an audit log entry. */
export async function writeAudit(db: Client, entry: AuditEntry): Promise<void> {
    await db.query({
        text: `INSERT INTO admin.audit_log (user_id, username, action, result, ip, user_agent, details, api_key_id, session_id, subject_user_id)
               VALUES ($1, $2, $3, $4, $5::inet, $6, $7::jsonb, $8, $9, $10)`,
        values: [
            entry.userId,
            entry.username,
            entry.action,
            entry.result,
            entry.ip,
            entry.userAgent,
            JSON.stringify(entry.details ?? {}),
            entry.apiKeyId ?? null,
            entry.sessionId ?? null,
            entry.subjectUserId ?? null,
        ],
    });
}

/** Creates an account whose temporary password lasts `TEMPORARY_PASSWORD_LIFETIME_MINUTES`. Returns the new user id. */
export async function createUser(
    db: Client,
    user: NewUser & { email: string },
): Promise<string> {
    const { rows } = await db.query<{ id: string }>({
        text: `INSERT INTO admin.users
                   (username, display_name, password_hash, role, webauthn_user_handle, password_expires_at, email)
               VALUES (lower($1), $2, $3, $4::admin.role, $5, now() + make_interval(mins => $6), $7)
               RETURNING id`,
        values: [
            user.username,
            user.displayName,
            user.temporaryPasswordHash,
            user.role,
            user.webauthnUserHandle,
            TEMPORARY_PASSWORD_LIFETIME_MINUTES,
            user.email,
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
