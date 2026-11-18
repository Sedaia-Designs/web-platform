// AI-written at the user's request: date helpers for admin auth expiries.
//
// The database is the authority on every expiry: the SQL helpers compute them with
// Postgres `now()`. These give the Worker the same times for things the database
// doesn't set, such as the cookie's `Expires` and the expiry times sent to the client.
// The Worker's clock and Postgres's can differ by a moment, so never use these to
// decide whether a session is still valid; `getSession`'s flags do that.
import {
    ELEVATION_DURATION_MINUTES,
    IDLE_TIMEOUT_MINUTES,
    LOCKOUT_DURATION_MINUTES,
    PRE_LOGIN_SESSION_MINUTES,
    SESSION_ABSOLUTE_LIFETIME_MINUTES,
    TEMPORARY_PASSWORD_LIFETIME_MINUTES,
} from '~/v2/admin/constants';

const MS_PER_MINUTE = 60_000;

/**
 * Adds minutes to a time.
 *
 * @param minutes How many minutes to add.
 * @param from The starting time; defaults to now.
 * @return A new `Date`, `minutes` after `from`.
 */
export function addMinutes(minutes: number, from: Date = new Date()): Date {
    return new Date(from.getTime() + minutes * MS_PER_MINUTE);
}

/** When a pre-login (`password_verified`) session made now ends. Matches `createSession`. */
export function preLoginExpiry(from?: Date): Date {
    return addMinutes(PRE_LOGIN_SESSION_MINUTES, from);
}

/** When a session signed in now hits its absolute lifetime. Matches `promoteSession`. */
export function sessionExpiry(from?: Date): Date {
    return addMinutes(SESSION_ABSOLUTE_LIFETIME_MINUTES, from);
}

/**
 * When a session goes idle, counting from its last POST, PUT or DELETE.
 *
 * @param lastActivity The row's `last_activity_at`; defaults to now.
 */
export function idleExpiry(lastActivity?: Date): Date {
    return addMinutes(IDLE_TIMEOUT_MINUTES, lastActivity);
}

/** When a sudo elevation granted now ends. Matches `elevateSession`. */
export function elevationExpiry(from?: Date): Date {
    return addMinutes(ELEVATION_DURATION_MINUTES, from);
}

/** When an account locked now unlocks. Matches `recordFailedLogin` with `LOCKOUT_DURATION_MINUTES`. */
export function lockoutExpiry(from?: Date): Date {
    return addMinutes(LOCKOUT_DURATION_MINUTES, from);
}

/** When a temporary password issued now stops working. Matches `createUser`. */
export function temporaryPasswordExpiry(from?: Date): Date {
    return addMinutes(TEMPORARY_PASSWORD_LIFETIME_MINUTES, from);
}

/**
 * The earlier of two times. A session ends at whichever comes first, its idle
 * expiry or its absolute expiry, so use it to tell the client when to expect that.
 */
export function earliest(a: Date, b: Date): Date {
    return a.getTime() <= b.getTime() ? a : b;
}

/**
 * Whole seconds from now until `date`, never negative. Use it for `Max-Age` or a
 * `Retry-After` header.
 */
export function secondsUntil(date: Date, now: Date = new Date()): number {
    return Math.max(0, Math.ceil((date.getTime() - now.getTime()) / 1000));
}
