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
