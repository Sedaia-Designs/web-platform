import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Client } from 'pg';
import type { AppEnv } from '~/env.ts';
import {
    DUMMY_PASSWORD_HASH,
    LOCKOUT_DURATION_MINUTES,
    MAX_FAILED_LOGIN_ATTEMPTS,
    MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES,
} from '~/v2/admin/constants.ts';
import { verifyPassword } from './password.ts';
import { recordFailedLogin } from './sql.ts';

/** Hashed in place of the request's password when it sent none, or not a string. */
const FALLBACK_PASSWORD = 'no-password-given';

/** A user id no account has, for the haze path's stand-in lockout update. */
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

/**
 * Builds the response to a failed sign-in attempt.
 *
 * Call {@link respond} on its own for a plain error response, or chain the
 * optional steps first:
 *
 * ```ts
 * // Unknown username: spend as long as a real password check.
 * return new InvalidAttempt(c).withHaze(password).respond();
 *
 * // Wrong password for a real user: count it towards the lockout.
 * return new InvalidAttempt(c).withProfile(db, user.id).respond();
 * ```
 */
export class InvalidAttempt {
    private readonly c: Context<AppEnv>;
    private readonly message: string;
    private readonly statusCode: ContentfulStatusCode;
    private hazePassword: string | null = null;
    private hazeDb: Client | null = null;
    private profile: { db: Client; userId: string } | null = null;

    /**
     * @param c The request context the response is built from.
     * @param message The error message sent to the client.
     * @param statusCode The HTTP status of the response.
     */
    constructor(
        c: Context<AppEnv>,
        message = 'Invalid attempt',
        statusCode: ContentfulStatusCode = 401,
    ) {
        this.c = c;
        this.message = message;
        this.statusCode = statusCode;
    }

    /**
     * Runs a password check against a dummy hash before responding, so the reply
     * takes as long as a wrong password for a real user. Use it wherever there is
     * no real hash to check against, such as an unknown username.
     *
     * Given `db`, it also runs the lockout update {@link withProfile} would, against a
     * user id that matches no row, so the reply makes the same database round trip
     * as a wrong password too.
     *
     * @param password The password from the request; anything but a string is
     *     replaced with a fixed stand-in.
     * @param db The request's admin database client, when one is open.
     * @return This builder, for chaining.
     */
    withHaze(password?: unknown, db?: Client): this {
        this.hazePassword =
            typeof password === 'string' ? password : FALLBACK_PASSWORD;
        this.hazeDb = db ?? null;
        return this;
    }

    /**
     * Records the failure against the user's account before responding, locking it
     * for {@link LOCKOUT_DURATION_MINUTES} after {@link MAX_FAILED_LOGIN_ATTEMPTS} within
     * {@link MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES}.
     *
     * @param db The request's admin database client.
     * @param userId The id of the user whose password was wrong.
     * @return This builder, for chaining.
     */
    withProfile(db: Client, userId: string): this {
        this.profile = { db, userId };
        return this;
    }

    /**
     * Runs the chosen steps, then builds the error response.
     *
     * @return A promise that resolves to the JSON error response.
     */
    async respond(): Promise<Response> {
        if (this.hazePassword !== null) {
            await verifyPassword(this.hazePassword, DUMMY_PASSWORD_HASH);
        }
        if (this.hazeDb) {
            // Same statement as a real failure, but it updates nothing.
            await recordFailedLogin(
                this.hazeDb,
                NIL_UUID,
                MAX_FAILED_LOGIN_ATTEMPTS,
                LOCKOUT_DURATION_MINUTES,
                MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES,
            );
        }
        if (this.profile) {
            await recordFailedLogin(
                this.profile.db,
                this.profile.userId,
                MAX_FAILED_LOGIN_ATTEMPTS,
                LOCKOUT_DURATION_MINUTES,
                MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES,
            );
        }
        return this.c.json<ErrorResponse>(
            { error: this.message },
            this.statusCode,
        );
    }
}
