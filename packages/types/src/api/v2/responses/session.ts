import type { AccountRole } from '../../../database/index.js';

/** Body of `GET /v2/admin/session`. */
export interface SessionResponse {
    username: string;
    displayName: string;
    role: AccountRole;
    /** Public URL of the account's profile picture, or `null` when it has none. */
    avatarUrl: string | null;
    /** ISO time the session signs out without activity. */
    idleExpiresAt: string;
    /** ISO time the session ends however active it is. */
    absoluteExpiresAt: string;
    /** ISO time the latest sudo elevation ends (or ended), or `null` if the session never elevated. */
    elevatedUntil: string | null;
}

/** Body of `POST /v2/admin/session/keepalive`. */
export interface KeepaliveResponse {
    /** ISO time the session now signs out without activity. */
    idleExpiresAt: string;
}
