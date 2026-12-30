// region Imports
import type {
    ErrorResponse,
    LoginNext,
    LoginResponse,
    PasswordResetResponse,
} from '@sedaia/types/api/v2/responses';
import {
    PASSWORD_BODY_MAX_BYTES,
    PASSWORD_MAX_LENGTH,
} from '~/v2/admin/constants.ts';
import { bodyLimit } from 'hono/body-limit';
import {
    Audit,
    checkPassword,
    createSession,
    getUser,
    hashPassword,
    hasPasskey,
    InvalidAttempt,
    newSessionToken,
    preLoginExpiry,
    readSessionHash,
    replaceTemporaryPassword,
    requestMeta,
    requireStage,
    resetFailedLogins,
    revokeOtherSessions,
    revokeSession,
    sessionPublicId,
    setSessionCookie,
    transaction,
    useAdminDatabase,
    verifyPassword,
} from '~/v2/admin/lib';
import { createRouter } from '~/lib/router.ts';
// endregion

/**
 * The password step and the temporary password reset, under `/v2/admin/login/password`.
 *
 * - `POST /`: body `{ username, password }`. Starts a stage 1 session and answers
 *   `{ next }`, the step the client takes next: `'password-reset'`,
 *   `'enroll-passkey'` or `'check-passkey'`.
 * - `POST /reset`: stage 1 only. Body `{ newPassword }`. Replaces a temporary
 *   password, moves the session to a new token, signs out the user's other sessions
 *   and answers `{ next }`: `'enroll-passkey'` or `'check-passkey'`.
 *
 * Most failures answer 401 without saying which check failed; the audit log records
 * the reason. A malformed or unacceptable new password answers 400 with the problem.
 */
export const password = createRouter();

// region Username & Password Challenge
password.post(
    // region Params
    '/',
    // Refuse oversized bodies before parsing them
    bodyLimit({
        maxSize: PASSWORD_BODY_MAX_BYTES,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    }),
    // endregion
    async (c) => {
        // region Request Info
        // A body that isn't a JSON object (invalid, `null`, a number…) counts as
        // having no fields.
        const body: unknown = await c.req.json().catch(() => null);
        const { username, password } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { username?: unknown; password?: unknown };
        const metadata = requestMeta(c);

        // Open the database first: every attempt is audit-logged, even malformed ones
        const db = await useAdminDatabase(c);
        // endregion
        // region Audit Setup
        // Records this attempt as `auth.login`, under whatever username was typed
        const audit = new Audit({
            db,
            username: typeof username === 'string' ? username : null,
            action: 'auth.login',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
        });
        // endregion
        // region Validate Request
        // Ensure username and password are strings
        if (typeof username !== 'string' || typeof password !== 'string') {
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
        const user = await getUser(db, username);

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
        // region Create Session
        const previousSession = await readSessionHash(c);
        const tokenHash = await newSessionToken();

        // The session swap, counter reset and success audit commit
        // together or not at all, and the cookie is only set once they have
        const next = await transaction(db, async () => {
            // Revoke the session this browser already holds, if any, so it can't
            // outlive the new one
            if (previousSession) await revokeSession(db, previousSession);

            await createSession(
                db,
                tokenHash.hash,
                user.id,
                metadata.ip,
                metadata.userAgent,
            );
            audit.setSessionId(await sessionPublicId(tokenHash.hash));

            await resetFailedLogins(db, user.id);

            // Reset the temporary password, enroll a first passkey, or check an
            // existing one
            let next: LoginNext;
            if (user.password_reset_required) next = 'password-reset';
            else if (!(await hasPasskey(db, user.id))) next = 'enroll-passkey';
            else next = 'check-passkey';

            await audit.success({
                next,
                replacedSession: previousSession !== null,
            });
            return next;
        });

        setSessionCookie(c, tokenHash.token, preLoginExpiry());
        return c.json<LoginResponse>({ next });
        // endregion
    },
);
// endregion

// region Reset
password.post(
    // region Params
    '/reset',
    requireStage('password_verified'),
    bodyLimit({
        maxSize: PASSWORD_BODY_MAX_BYTES,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    }),
    // endregion
    async (c) => {
        // region SessionInfo
        const { session, hash } = c.get('adminSession')!;

        // The client requireStage already opened, and the request's IP and user agent
        const db = await useAdminDatabase(c);
        const metadata = requestMeta(c);

        const body: unknown = await c.req.json().catch(() => null);
        // endregion
        // region Audit Setup
        // Records this attempt as `auth.password.reset`, under the session's user
        // rather than anything in the body
        const audit = new Audit({
            db,
            userId: session.user_id,
            username: session.username,
            action: 'auth.password.reset',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
            sessionId: await sessionPublicId(hash),
        });
        // endregion
        // region Set New Password
        const { newPassword } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { newPassword?: unknown };

        if (typeof newPassword !== 'string') {
            return audit.fail(
                'failure',
                new InvalidAttempt(c, 'Malformed request', 400),
                { reason: 'malformed_request' },
            );
        }
        // endregion
        // region Load User
        const user = await getUser(db, session.username);
        if (!user) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'unknown_user',
            });
        }
        if (!user.password_reset_required) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'reset_not_required',
            });
        }
        if (user.password_expired) {
            return audit.fail(
                'denied',
                new InvalidAttempt(
                    c,
                    'Password expired, please contact the Administrator',
                ),
                {
                    reason: 'password_expired',
                },
            );
        }
        // endregion
        // region Verify Password
        if (!checkPassword(newPassword)) {
            return audit.fail(
                'failure',
                new InvalidAttempt(
                    c,
                    'Password must be 8 to 64 characters',
                    400,
                ),
                {
                    reason: 'password_rejected',
                },
            );
        }

        if (await verifyPassword(newPassword, user.password_hash)) {
            return audit.fail(
                'failure',
                new InvalidAttempt(c, 'Choose a different password', 400),
                {
                    reason: 'same_password',
                },
            );
        }
        // endregion
        // region Replace Password
        const passwordHash = await hashPassword(newPassword);
        const newToken = await newSessionToken();

        const tempReplace = await replaceTemporaryPassword(
            db,
            user.id,
            passwordHash,
            hash,
            newToken.hash,
        );

        if (!tempReplace) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'session_invalid',
            });
        }

        // The session now continues under the new token
        audit.setSessionId(await sessionPublicId(newToken.hash));

        const revokedSessions = await revokeOtherSessions(
            db,
            user.id,
            newToken.hash,
        );

        const hasPasskeys = await hasPasskey(db, user.id);
        const next: PasswordResetResponse['next'] = hasPasskeys
            ? 'check-passkey'
            : 'enroll-passkey';
        await audit.success({ next, revokedSessions });

        setSessionCookie(c, newToken.token, preLoginExpiry());
        return c.json<PasswordResetResponse>({ next });
        // endregion
    },
);
// endregion
