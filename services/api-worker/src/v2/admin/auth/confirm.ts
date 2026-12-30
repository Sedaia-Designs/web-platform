// region Imports
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import {
    PASSWORD_BODY_MAX_BYTES,
    PASSWORD_MAX_LENGTH,
} from '~/v2/admin/constants.ts';
import { bodyLimit } from 'hono/body-limit';
import {
    Audit,
    confirmDanger,
    getUser,
    InvalidAttempt,
    requestMeta,
    sessionPublicId,
    resetFailedLogins,
    transaction,
    useAdminDatabase,
    verifyPassword,
} from '~/v2/admin/lib';
// endregion

/**
 * `POST /v2/admin/auth/check`: the user re-enters their password to unlock their
 * next minor destructive action (see `requireDangerConfirmed`).
 *
 * Body: `{ password }`. Answers 204 and sets the session's single-use danger
 * confirmation on success, 401 on any failure, and 413 for an oversized body. A
 * wrong password counts toward the account lockout, as at sign-in.
 *
 * Its own router, mounted by auth/index.ts, so it gets that router's
 * `requireSession()` and rate limit without importing them back.
 */
export const confirm = createRouter();

confirm.post(
    '/',
    bodyLimit({
        maxSize: PASSWORD_BODY_MAX_BYTES,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    }),
    async (c) => {
        // region Request Info
        const { session, hash } = c.get('adminSession')!;
        // A body that isn't a JSON object (invalid, `null`, a number…) counts as
        // having no fields.
        const body: unknown = await c.req.json().catch(() => null);
        const { password } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { password?: unknown };
        const metadata = requestMeta(c);

        // Open the database first: every attempt is audit-logged, even malformed ones
        const db = await useAdminDatabase(c);
        // endregion
        // region Audit Setup
        // Records this attempt as `auth.verify`, under the session's user
        const audit = new Audit({
            db,
            userId: session.user_id,
            username: session.username,
            action: 'auth.verify',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
            sessionId: await sessionPublicId(hash),
        });
        // endregion
        // region Validate Request
        // Ensure the password is a string before measuring it
        if (typeof password !== 'string') {
            return audit.fail(
                'failure',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'malformed_request' },
            );
        }

        if ([...password].length > PASSWORD_MAX_LENGTH) {
            return audit.fail(
                'failure',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'password_too_long' },
            );
        }
        // endregion
        // region Load User
        const user = await getUser(db, session.username);

        if (!user) {
            return audit.fail(
                'failure',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'unknown_user' },
            );
        }

        // Every entry from here on belongs to this user
        audit.setUserId(user.id);

        // Ensure user is not locked, this must come before password verification
        if (user.locked) {
            return audit.fail(
                'denied',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'locked' },
            );
        }

        if (user.disabled) {
            return audit.fail(
                'denied',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'disabled' },
            );
        }
        // endregion
        // region Verify Password
        const validPassword = await verifyPassword(
            password,
            user.password_hash,
        );
        if (!validPassword) {
            return audit.fail(
                'failure',
                new InvalidAttempt(c).withProfile(db, user.id),
                { reason: 'wrong_password' },
            );
        }

        // Ensure the password hasn't expired. This must come after verification, so
        // only someone who knows the password learns that it expired
        if (user.password_expired) {
            return audit.fail(
                'denied',
                new InvalidAttempt(
                    c,
                    'Password expired, please contact the Administrator',
                ),
                { reason: 'password_expired' },
            );
        }
        // endregion

        // region Confirm Session
        // Set the single-use flag, clear the failed-attempt counter and
        // audit together. `false` means the session ended since the guard loaded it.
        const confirmed = await transaction(db, async () => {
            if (!(await confirmDanger(db, hash))) return false;

            await resetFailedLogins(db, user.id);
            await audit.success({ reason: 'user_authorized_action' });
            return true;
        });
        if (!confirmed) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'session_invalid',
            });
        }

        return c.body(null, 204);
        // endregion
    },
);
