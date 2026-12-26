/** Values of the `admin.role` enum. */
export type AccountRole = 'root' | 'sudoer' | 'user';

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

/** A new account for `createUser`. Root can't be created this way. */
export interface NewUser {
    username: string;
    displayName: string;
    temporaryPasswordHash: string;
    role: Exclude<AccountRole, 'root'>;
    /** 64 random bytes. */
    webauthnUserHandle: Uint8Array;
}

/** The signed-in user's own `admin.users` row, as `getAccount` returns it for `/account`. */
export interface AccountRow {
    username: string;
    display_name: string;
    /** `null` for an account without one, such as root. */
    email: string | null;
    role: AccountRole;
    /** R2 key of the profile picture in the asset bucket, or `null` when it has none. */
    avatar_key: string | null;
    created_at: Date;
    /** The new address waiting to be confirmed (`admin.email_changes`), or `null`. */
    pending_email: string | null;
    /** When the pending address's link expires, or `null` without one. */
    pending_email_expires_at: Date | null;
}

/** One of the user's live stage 2 sessions, as `listAccountSessions` returns it. */
export interface AccountSessionRow {
    /** The first 32 hex digits of SHA-256 over `token_hash`: never the hash itself. */
    id: string;
    current: boolean;
    created_at: Date;
    last_activity_at: Date;
    /** `host(ip)`, without the netmask. */
    ip: string | null;
    user_agent: string | null;
}
