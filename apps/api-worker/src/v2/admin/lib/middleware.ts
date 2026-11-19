import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '~/env';
import { waitUntil } from '~/lib/database';
import { getSession, Role, Stage } from '~/v2/admin/lib/sql.ts';
import { readSessionHash } from '~/v2/admin/lib/tokens.ts';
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
const ROLE_RANK: Record<Role, number> = { user: 0, sudoer: 1, root: 2 };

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

async function retrieveSessionInfo(c: Context<AppEnv>) {
    // Stage 0: no cookie or malformed one
    const sessionHash = await readSessionHash(c);
    if (!sessionHash) throw new NoSessionException();

    const db = await useAdminDatabase(c);
    const session = await getSession(db, sessionHash, IDLE_TIMEOUT_MINUTES);

    // Stage 0: The row is gone, revoked, passed it's absolute expiry, or the user is disabled
    if (!session || session.revoked || session.expired || session.disabled) {
        throw new RevokedSessionException();
    }

    return { db, session, sessionHash };
}

/**
 * Turns a session exception from `retrieveSessionInfo` into a 401. Anything else
 * (such as a pg `DatabaseError`) is rethrown, so `errorHandler` logs it and answers
 * with a generic 500 instead of sending database details to the client.
 */
function rejectSession(c: Context<AppEnv>, error: unknown): Promise<Response> {
    if (error instanceof DatabaseException) {
        return new InvalidAttempt(c, error.message).respond();
    }
    throw error;
}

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

export function requireRole(role: Role) {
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
