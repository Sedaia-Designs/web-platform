import type { AccountRole } from '../../../database/index.js';

/** Body of `GET /v2/admin/account` and `PATCH /v2/admin/account`: the signed-in user's profile. */
export interface AccountResponse {
    username: string;
    displayName: string;
    /** `null` for an account without one, such as root. */
    email: string | null;
    role: AccountRole;
    /** Public URL of the account's profile picture, or `null` when it has none. */
    avatarUrl: string | null;
    /** ISO time the account was created. */
    createdAt: string;
    /**
     * A new address waiting for its emailed link to be opened, and when the link expires; `null`
     * when there is none. `email` stays the old address until then.
     */
    pendingEmail: { email: string; expiresAt: string } | null;
}

/** Body of `POST /v2/admin/account/email`: the profile, with the address now pending. */
export interface EmailChangeResponse extends AccountResponse {
    /** Whether the confirmation link reached the email service. `false` means ask again later. */
    emailSent: boolean;
}

/** One of the signed-in user's passkeys, as `GET /v2/admin/account/passkeys` lists it. */
export interface AccountPasskey {
    /** The WebAuthn credential id (base64url). Used in the passkey's routes. */
    id: string;
    /** The name the user gave it, or `null` when it has none. */
    nickname: string | null;
    /**
     * Whether the key can't be synced to other devices (no WebAuthn BE flag), such as a
     * security key. Only these can make the sudo step-up.
     */
    deviceBound: boolean;
    /** How the browser can reach the authenticator: `usb`, `nfc`, `internal`, `hybrid`, … */
    transports: string[];
    /** ISO time it was registered. */
    createdAt: string;
    /** ISO time it last signed in or stepped up, or `null` when it never has. */
    lastUsedAt: string | null;
}

/** One of the signed-in user's live sessions, as `GET /v2/admin/account/sessions` lists it. */
export interface AccountSession {
    /** An opaque id for the session's routes. Not the token or its stored hash. */
    id: string;
    /** Whether this is the session the request came from. */
    current: boolean;
    /** ISO time the user signed in. */
    createdAt: string;
    /** ISO time of the session's last POST, PUT or DELETE. */
    lastActivityAt: string;
    /** The IP the session signed in from, or `null` when it wasn't known. */
    ip: string | null;
    /** The user agent the session signed in with, or `null` when it wasn't sent. */
    userAgent: string | null;
}

/** Body of `POST /v2/admin/account/sessions/revoke-others`. */
export interface RevokeSessionsResponse {
    /** How many sessions were signed out. */
    revoked: number;
}
