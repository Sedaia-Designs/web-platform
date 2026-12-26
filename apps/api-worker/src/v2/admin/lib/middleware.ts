import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '~/env';
import { waitUntil } from '~/lib/database';
import {
    clearChallenge,
    consumeDanger,
    getSession,
    listPasskeys,
    revokeSession,
    AccountRole,
    Stage,
    touchSession,
} from '~/v2/admin/lib/sql.ts';
import { clearSessionCookie, readSessionHash } from '~/v2/admin/lib/tokens.ts';
import { InvalidAttempt } from '~/v2/admin/lib/invalid.ts';
import { useAdminDatabase } from '~/v2/admin/lib/client.ts';
import { IDLE_TIMEOUT_MINUTES } from '~/v2/admin/constants.ts';
import type { Context } from 'hono';
import {
    DatabaseException,
    NoSessionException,
    RevokedSessionException,
} from '~/lib/errors.ts';

/** Higher outranks lower: `requireRole('sudoer')` also lets root through. */
const ROLE_RANK: Record<AccountRole, number> = { user: 0, sudoer: 1, root: 2 };

/** Ends the request's database client, if one was opened, without delaying the response. */
export const closeAdminDatabase = createMiddleware<AppEnv>(async (c, next) => {
    try {
        await next();
    } finally {
        const pending = c.get('dbAdmin');
        if (pending) {
            const closing = pending.then(
                (client) =>
                    client
                        .end()
                        .catch((error: unknown) =>
                            console.error(
                                'Could not close the database client',
                                error,
                            ),
                        ),
                // The connection never opened; the route already reported that failure.
                () => undefined,
            );
            waitUntil(c, closing);
        }
    }
});

/**
 * Makes every WebAuthn challenge single-use. Mount it first on each
 * `…/verify` route, before `bodyLimit`, so it sees every answer the route gives.
 *
 * When the response isn't 2xx (an `InvalidAttempt`, a 413, or a 500 from a thrown
 * error), clears the cookie's session's `pending_challenge`, so the client has to call
 * `…/options` again. A success already cleared it (`promoteSession`, `elevateSession`).
 *
 * Only a session in `stage` is touched, so a stage 2 cookie sent to a stage 1 route
 * keeps its elevation challenge. A failure to clear is logged, never thrown, so it
 * can't replace the route's answer.
 *
 * @param stage The stage the route's challenge belongs to. See `Stage` in sql.ts.
 * @return The middleware.
 */
export function clearChallengeOnFailure(stage: Stage) {
    return createMiddleware<AppEnv>(async (c, next) => {
        await next();
        if (c.res.ok) return;

        try {
            const hash =
                c.get('adminSession')?.hash ?? (await readSessionHash(c));
            if (!hash) return;

            const db = await useAdminDatabase(c);
            await clearChallenge(db, hash, stage);
        } catch (error) {
            console.error('Could not clear the pending challenge', error);
        }
    });
}

/**
 * Loads the request's admin session from its cookie and checks it is still live.
 * It doesn't check the stage; each guard does that itself.
 *
 * A row that fails a check is revoked before throwing, so it can't be used again.
 *
 * @param c The request context.
 * @return The admin database client, the session row and the cookie token's hash.
 * @throws NoSessionException When there is no cookie, or it isn't shaped like a token.
 * @throws RevokedSessionException When no row has that hash, or the row is revoked,
 *     past its absolute expiry, idle (message `'Timed Out'`) or owned by a disabled user.
 */
async function retrieveSessionInfo(c: Context<AppEnv>) {
    // Stage 0: no cookie or malformed one
    const sessionHash = await readSessionHash(c);
    if (!sessionHash) throw new NoSessionException();

    const db = await useAdminDatabase(c);
    const session = await getSession(db, sessionHash, IDLE_TIMEOUT_MINUTES);

    // Stage 0: The row is gone, revoked, past its absolute expiry, or the user is disabled
    if (!session || session.revoked || session.expired || session.disabled) {
        await revokeSession(db, sessionHash);
        throw new RevokedSessionException();
    }

    // Stage 0: no POST, PUT or DELETE within the idle timeout
    if (session.idle) {
        await revokeSession(db, sessionHash);
        throw new RevokedSessionException('Timed Out');
    }

    return { db, session, sessionHash };
}

/**
 * Turns a session exception from `retrieveSessionInfo` into a 401 and deletes the
 * cookie. Anything else (such as a pg `DatabaseError`) is rethrown with the cookie
 * kept, so `errorHandler` logs it and answers with a generic 500 instead of sending
 * database details to the client, and a passing database fault doesn't sign anyone out.
 *
 * @param c The request context.
 * @param error What the guard caught.
 * @return The 401 response, for a session exception.
 * @throws The error itself, for anything else.
 */
function rejectSession(c: Context<AppEnv>, error: unknown): Promise<Response> {
    if (error instanceof DatabaseException) {
        clearSessionCookie(c);
        return new InvalidAttempt(c, error.message).respond();
    }
    throw error;
}

/**
 * Requires a live session in `stage`, then stores it in `adminSession`. Use it for the
 * stage 1 (`password_verified`) routes: the passkey step and account setup. Stage 2
 * routes use {@link requireSession}, which also records activity.
 *
 * Answers 401 when there is no live session (revoking it and deleting the cookie), or
 * when the session is in another stage (keeping both). Never extends the session.
 *
 * @param stage The stage the route requires. See `Stage` in sql.ts.
 * @return The middleware.
 */
export function requireStage(stage: Stage) {
    return createMiddleware<AppEnv>(async (c, next) => {
        try {
            const { session, sessionHash } = await retrieveSessionInfo(c);

            // Live, but not at the stage this route requires
            if (session.stage !== stage) return new InvalidAttempt(c).respond();

            c.set('adminSession', { hash: sessionHash, session });
        } catch (error) {
            return rejectSession(c, error);
        }
        // Outside the try, so errors from the route itself aren't caught here.
        return next();
    });
}

/**
 * Requires a stage 2 session whose role is at least `role`, ranked user < sudoer < root.
 * Reads the session a guard already loaded, so mount it after {@link requireSession}.
 *
 * Answers 401 when no session guard ran first or the session is in stage 1, and 403
 * `'Forbidden'` when the role is too low.
 *
 * @param role The lowest role the route accepts; `'sudoer'` also lets root through.
 * @return The middleware.
 */
export function requireRole(role: AccountRole) {
    return createMiddleware<AppEnv>(async (c, next) => {
        const adminSession = c.get('adminSession');

        if (adminSession === undefined) {
            return new InvalidAttempt(c).respond();
        }

        const { session } = adminSession;

        // Roles only count at stage 2, once the passkey step has succeeded
        if (session.stage !== 'authenticated') {
            return new InvalidAttempt(c).respond();
        }

        // Signed in, but outranked by the role this route requires
        if (ROLE_RANK[session.role] < ROLE_RANK[role]) {
            return new InvalidAttempt(c, 'Forbidden', 403).respond();
        }

        return next();
    });
}

/**
 * Requires a live stage 2 (`authenticated`) session, then stores it in `adminSession`.
 * Mount it on every sub-router behind sign-in, before {@link requireRole} and
 * {@link requireElevated}.
 *
 * POST, PUT and DELETE count as user activity and reset the idle timer with
 * `touchSession`, updating `session.idle_expires_at` to match. GET never does, so
 * polling can't keep a session alive.
 *
 * Answers 401 when there is no live session (revoking it and deleting the cookie),
 * when the session is in stage 1 (keeping both), or when it was revoked while its
 * activity was being recorded.
 *
 * @return The middleware.
 */
export function requireSession() {
    return createMiddleware<AppEnv>(async (c, next) => {
        try {
            const adminSession = await retrieveSessionInfo(c);

            const { db, session, sessionHash: hash } = adminSession;
            if (session.stage !== 'authenticated')
                return new InvalidAttempt(c).respond();

            if (['POST', 'PUT', 'DELETE'].includes(c.req.method)) {
                const idleExpiresAt = await touchSession(
                    db,
                    hash,
                    IDLE_TIMEOUT_MINUTES,
                );
                if (!idleExpiresAt) return new InvalidAttempt(c).respond(); // revoked mid-request
                session.idle_expires_at = idleExpiresAt; // Keep adminSession current for /session/keepalive
            }

            c.set('adminSession', { session, hash });
        } catch (error) {
            return rejectSession(c, error);
        }
        return next();
    });
}

/**
 * Requires a sudo step-up: a device-bound passkey check (`/auth/elevate/verify`)
 * within the last `ELEVATION_DURATION_MINUTES`. Use it for root-level actions, after
 * {@link requireSession} and `requireRole('sudoer')`. Root isn't exempt.
 *
 * Reads the database's `elevated` flag rather than comparing `elevated_until` with the
 * Worker's clock, and never extends the elevation.
 *
 * Answers 401 when no session guard ran first or the session is in stage 1, and 403
 * `'Elevation required'` when there is no current step-up, keeping the session; the
 * client should then run the step-up and retry.
 *
 * @return The middleware.
 */
export function requireElevated() {
    return createMiddleware<AppEnv>(async (c, next) => {
        const adminSession = c.get('adminSession');
        if (adminSession === undefined) return new InvalidAttempt(c).respond();

        const { session } = adminSession;
        if (session.stage !== 'authenticated')
            return new InvalidAttempt(c).respond();

        if (!session.elevated)
            return new InvalidAttempt(c, 'Elevation required', 403).respond();

        return next();
    });
}

/**
 * Requires a danger confirmation, a password re-entry (`/auth/check`)
 * since the session's last destructive action. Use it for minor destructive actions
 * within the user's own space, such as deleting a blog post or a stored CDN file,
 * after {@link requireSession}. Dangerous operations (user creation or deletion,
 * administrative actions) need a passkey step-up: use {@link requireElevated}.
 *
 * The confirmation is single-use. It's consumed in one atomic update before the route
 * runs, rather than cleared after the response, so two requests sent together can't
 * both pass on one confirmation. It's used up whether the action then succeeds or
 * fails; the client confirms again to retry.
 *
 * Answers 401 when no session guard ran first or the session is in stage 1, and 403
 * `'Confirmation required'` when there is no confirmation to use, keeping the session;
 * the client should then run the check and retry.
 *
 * @return The middleware.
 */
export function requireDangerConfirmed() {
    return createMiddleware<AppEnv>(async (c, next) => {
        const adminSession = c.get('adminSession');
        if (adminSession === undefined) return new InvalidAttempt(c).respond();

        const { session, hash } = adminSession;
        if (session.stage !== 'authenticated')
            return new InvalidAttempt(c).respond();

        const db = await useAdminDatabase(c);
        if (!(await consumeDanger(db, hash)))
            return new InvalidAttempt(
                c,
                'Confirmation required',
                403,
            ).respond();

        return next();
    });
}

/**
 * Requires the strongest step-up the account can give, for changes to its own sign-in
 * methods such as adding or removing a passkey, after {@link requireSession}.
 *
 * - An account with a device-bound passkey needs a current security key step-up, as
 *   {@link requireElevated}: a stolen session and password alone can't change its keys.
 *   An unused password confirmation doesn't count, and isn't used up.
 * - An account with only synced passkeys can't step up, so it needs a password
 *   confirmation instead, used up as in {@link requireDangerConfirmed}.
 *
 * Answers 401 when no session guard ran first or the session is in stage 1, and 403
 * `'Elevation required'` or `'Confirmation required'`, keeping the session; the client
 * should then run the step-up it names and retry.
 *
 * @return The middleware.
 */
export function requireStepUp() {
    return createMiddleware<AppEnv>(async (c, next) => {
        const adminSession = c.get('adminSession');
        if (adminSession === undefined) return new InvalidAttempt(c).respond();

        const { session, hash } = adminSession;
        if (session.stage !== 'authenticated')
            return new InvalidAttempt(c).respond();

        const db = await useAdminDatabase(c);
        const securityKeys = await listPasskeys(db, session.user_id, true);
        if (securityKeys.length > 0) {
            if (!session.elevated)
                return new InvalidAttempt(
                    c,
                    'Elevation required',
                    403,
                ).respond();
            return next();
        }

        if (!(await consumeDanger(db, hash)))
            return new InvalidAttempt(
                c,
                'Confirmation required',
                403,
            ).respond();

        return next();
    });
}
