// HANDWRITTEN API ONLY, NO LLM ASSISTANCE
// Ported from the handwritten Kotlin `v2/admin/types/UserSession.kt` during the Workers
// migration, with the user's permission. Keep further `/v2` changes handwritten.

/**
 * The classification of a user within the system.
 *
 * Distinguishes standard users from users with elevated administrative privileges.
 */
export type UserType = 'DEFAULT' | 'ADMIN' | 'ROOT';

export type SessionStage = 'EXPIRED' | 'PASSWORD_VERIFIED' | 'ACTIVE';

/** Default absolute session lifetime: 4 hours. */
export const SESSION_TIMEOUT_MS = 4 * 60 * 60 * 1000;
/** Default idle lifetime: 5 minutes. */
export const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * An authenticated user session within the system.
 *
 * Contains the user identity, authorization classification, session token, login timestamp,
 * and expiration timestamps needed to validate and manage an active session.
 */
export interface UserSession {
    name: string;
    /** User ID (UUID). */
    uuid: string;
    userType: UserType;

    // Session
    /** Session ID (UUID). */
    sessionId: string;
    tokenHash: string;
    state: SessionStage;

    createdAt: Date;
    sessionTimeoutMs: number;
    expiresAt: Date;
    lastActivity: Date;
    idleTimeoutMs: number;
    idleExpiresAt: Date;
}

/** The fields Kotlin's `UserSession` constructor required; the rest have defaults there. */
export type UserSessionInit = Omit<
    UserSession,
    'sessionTimeoutMs' | 'expiresAt' | 'idleTimeoutMs' | 'idleExpiresAt'
> &
    Partial<Pick<UserSession, 'sessionTimeoutMs' | 'idleTimeoutMs'>>;

/**
 * Builds a `UserSession`, applying the Kotlin defaults: a 4-hour session timeout, a 5-minute
 * idle timeout, and expiry times derived from `createdAt` and `lastActivity`.
 */
export function createUserSession(init: UserSessionInit): UserSession {
    const sessionTimeoutMs = init.sessionTimeoutMs ?? SESSION_TIMEOUT_MS;
    const idleTimeoutMs = init.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
    return {
        ...init,
        sessionTimeoutMs,
        expiresAt: new Date(init.createdAt.getTime() + sessionTimeoutMs),
        idleTimeoutMs,
        idleExpiresAt: new Date(init.lastActivity.getTime() + idleTimeoutMs),
    };
}
