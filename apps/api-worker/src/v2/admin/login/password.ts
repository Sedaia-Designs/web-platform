import {
    PASSWORD_BODY_MAX_BYTES,
    PASSWORD_MAX_LENGTH,
} from '~/v2/admin/constants.ts';
import { bodyLimit } from 'hono/body-limit';
import {
    Audit,
    createSession,
    getUser,
    hasPasskey,
    InvalidAttempt,
    newSessionToken,
    preLoginExpiry,
    readSessionHash,
    requestMeta,
    resetFailedLogins,
    revokeSession,
    setSessionCookie,
    transaction,
    useAdminDatabase,
    verifyPassword,
} from '~/v2/admin/lib';
import { createRouter } from '~/lib/router.ts';

export const password = createRouter();

// Username & Password Challenge
password.post(
    '/',
    // AI-written: refuse oversized bodies before parsing them
    bodyLimit({
        maxSize: PASSWORD_BODY_MAX_BYTES,
        onError: (c) => c.json({ error: 'Request too large' }, 413),
    }),
    async (c) => {
        // Extract constants from the request. A body that isn't a JSON object
        // (invalid, `null`, a number…) counts as having no fields.
        const body: unknown = await c.req.json().catch(() => null);
        const { username, password } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { username?: unknown; password?: unknown };
        const metadata = requestMeta(c);

        // Open the database first: every attempt is audit-logged, even malformed ones
        const db = await useAdminDatabase(c);

        // Records this attempt as `auth.login`, under whatever username was typed
        const audit = new Audit({
            db,
            username: typeof username === 'string' ? username : null,
            action: 'auth.login',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
        });

        // Ensure username and password are strings
        if (typeof username !== 'string' || typeof password !== 'string') {
            return audit.fail(
                'failure',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'malformed_request' },
            );
        }

        // Validate password length
        if ([...password].length > PASSWORD_MAX_LENGTH) {
            return audit.fail(
                'failure',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'password_too_long' },
            );
        }

        // Retrieve User Profile
        const user = await getUser(db, username);

        // Ensure user exists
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

        // Ensure user is not disabled
        if (user.disabled) {
            return audit.fail(
                'denied',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'disabled' },
            );
        }

        // Verify password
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

        const previousSession = await readSessionHash(c);
        const tokenHash = await newSessionToken();

        // AI-written: the session swap, counter reset and success audit commit
        // together or not at all, and the cookie is only set once they have
        const next = await transaction(db, async () => {
            // Revoke the session this browser already holds, if any, so it can't
            // outlive the new one
            if (previousSession) await revokeSession(db, previousSession);

            // Create the session
            await createSession(
                db,
                tokenHash.hash,
                user.id,
                metadata.ip,
                metadata.userAgent,
            );

            // Reset failed logins
            await resetFailedLogins(db, user.id);

            // Pick the next step: reset the temporary password, enroll a first
            // passkey, or check an existing one
            let next: 'password-reset' | 'enroll-passkey' | 'check-passkey';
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
        return c.json({ next });
    },
);
