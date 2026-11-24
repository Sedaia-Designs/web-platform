import { auth } from '~/v2/admin/auth/index.ts';
import {
    PASSWORD_BODY_MAX_BYTES,
    PASSWORD_MAX_LENGTH,
} from '~/v2/admin/constants.ts';
import { bodyLimit } from 'hono/body-limit';
import {
    Audit,
    getUser,
    InvalidAttempt,
    requestMeta,
    useAdminDatabase,
    verifyPassword,
} from '~/v2/admin/lib';

auth.post(
    '/check',
    bodyLimit({
        maxSize: PASSWORD_BODY_MAX_BYTES,
        onError: (c) => c.json({ error: 'Request too large' }, 413),
    }),
    async (c) => {
        const { session } = c.get('adminSession')!;
        // region Request Info
        // Extract constants from the request. A body that isn't a JSON object
        // (invalid, `null`, a number…) counts as having no fields.
        const body: unknown = await c.req.json().catch(() => null);
        const { password } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { password?: unknown };
        const metadata = requestMeta(c);

        // Open the database first: every attempt is audit-logged, even malformed ones
        const db = await useAdminDatabase(c);
        // endregion
        // region Audit Setup
        // Records this attempt as `auth.login`, under whatever username was typed
        const audit = new Audit({
            db,
            username: session.username,
            action: 'auth.verify',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
        });
        // endregion
        // region Validate Request
        // Validate password length
        if ([...password].length > PASSWORD_MAX_LENGTH) {
            return audit.fail(
                'failure',
                new InvalidAttempt(c).withHaze(password, db),
                { reason: 'password_too_long' },
            );
        }
        // endregion
        // region Load User
        // Retrieve User Profile
        const user = await getUser(db, session.username);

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
        // endregion
        // region Verify Password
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
        // endregion

        await audit.success({ reason: 'user_authorized_action' });
        c.status(204);
    },
);
