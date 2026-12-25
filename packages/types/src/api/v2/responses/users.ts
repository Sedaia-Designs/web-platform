import type { AccountRole } from '../../../database/index.js';

/**
 * Where an account's latest invite stands: `none` when it never had one, `open` while its
 * link works, and `expired` when its time ran out unused.
 */
export type AdminInviteState = 'none' | 'open' | 'expired' | 'used' | 'revoked';

/** One account, as `GET /v2/admin/users` lists it. */
export interface AdminUser {
    id: string;
    username: string;
    displayName: string;
    /** `null` for an account without one, such as root. */
    email: string | null;
    role: AccountRole;
    /** Public URL of the account's profile picture, or `null` when it has none. */
    avatarUrl: string | null;
    disabled: boolean;
    /** ISO time the account was created. */
    createdAt: string;
    hasPasskey: boolean;
    /** The account's latest invite. */
    invite: {
        state: AdminInviteState;
        /** ISO time the invite expires or expired; `null` when `state` is `none`. */
        expiresAt: string | null;
    };
}

/** Body of `POST /v2/admin/users` and `POST /v2/admin/users/{id}/invite`. */
export interface AdminInviteResponse extends AdminUser {
    /** `false` when the account and invite were saved but the email couldn't be sent. */
    emailSent: boolean;
}
