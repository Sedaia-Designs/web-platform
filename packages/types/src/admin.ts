/** Values of the `admin.role` enum. */
export type AccountRole = 'root' | 'sudoer' | 'user';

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

/** An `admin.users` row as `getUser` returns it, with its time checks done by Postgres. */
export interface UserLogin {
    id: string;
    /** Always lowercase. */
    username: string;
    display_name: string;
    /** The encoded scrypt hash; see `hashPassword`. */
    password_hash: string;
    role: AccountRole;
    /** The password is temporary and must be replaced before the passkey steps. */
    password_reset_required: boolean;
    /** `password_expires_at` has passed. */
    password_expired: boolean;
    /** `disabled_at` is set. */
    disabled: boolean;
    /** `locked_until` is still in the future. */
    locked: boolean;
    /** The WebAuthn user id, the same for all of the user's passkeys. */
    webauthn_user_handle: Uint8Array;
}

/** A credential as offered in `allowCredentials`. */
export interface PasskeyDescriptor {
    credential_id: string;
    transports: string[];
}

/** A session's outstanding WebAuthn challenge and the user it belongs to. */
export interface PendingChallenge {
    user_id: string;
    pending_challenge: string;
    webauthn_user_handle: Uint8Array;
}

/** A stored credential, as `verifyAuthenticationResponse` needs it. */
export interface Passkey {
    public_key_cose: Uint8Array;
    sign_count: number;
    transports: string[];
    /** The WebAuthn BE flag: a syncable key. Only keys without it can elevate. */
    backup_eligible: boolean;
}

/** A verified registration for `insertPasskey`. */
export interface NewPasskey {
    credentialId: string;
    userId: string;
    publicKeyCose: Uint8Array;
    signCount: number;
    transports: string[];
    backupEligible: boolean;
    nickname: string | null;
}

/**
 * A session joined with its user, as `getSession` returns it. The boolean flags
 * are computed by Postgres, so they never depend on the Worker's clock.
 */
export interface SessionRow {
    user_id: string;
    username: string;
    display_name: string;
    role: AccountRole;
    /** `revoked_at` is set. */
    revoked: boolean;
    stage: Stage;
    /** Past `absolute_expires_at`. */
    expired: boolean;
    /** No activity within the idle timeout passed to `getSession`. */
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

/** One `admin.audit_log` row, as `writeAudit` inserts it. */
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

/** A new account for `createUser`. Root can't be created this way. */
export interface NewUser {
    username: string;
    displayName: string;
    temporaryPasswordHash: string;
    role: Exclude<AccountRole, 'root'>;
    /** 64 random bytes. */
    webauthnUserHandle: Uint8Array;
}
