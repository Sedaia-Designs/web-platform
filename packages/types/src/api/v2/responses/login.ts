import type { AccountRole } from '../../../database/index.js';

/**
 * What the account must do after a correct password: change its temporary
 * password, register a first passkey, or sign in with an existing one.
 */
export type LoginNext = 'password-reset' | 'enroll-passkey' | 'check-passkey';

/** Body of a successful `POST /v2/admin/login/password`. */
export interface LoginResponse {
    next: LoginNext;
}

/** Body of a successful `POST /v2/admin/login/password/reset`. */
export interface PasswordResetResponse {
    next: Exclude<LoginNext, 'password-reset'>;
}

/**
 * Body of a successful `POST /v2/admin/login/invite`: the invited account, which
 * chooses its password next.
 */
export interface InviteAcceptResponse {
    next: 'password-reset';
    username: string;
}

/**
 * Body of a successful `POST /v2/admin/login/passkey/verify` or
 * `POST /v2/admin/login/enroll/verify`: the signed-in session.
 */
export interface PasskeyResponse {
    username: string;
    displayName: string;
    role: AccountRole;
    /** ISO time the session signs out without activity. */
    idleExpiresAt: string;
    /** ISO time the session ends however active it is. */
    absoluteExpiresAt: string;
}
