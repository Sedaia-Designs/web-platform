import { bodyLimit } from 'hono/body-limit';
import { createRouter } from '~/lib/router';
import {
    adminAuthRateLimit,
    transaction,
    readSessionHash,
    revokeSession,
    getUser,
    useAdminDatabase,
    verifyPassword,
    InvalidAttempt,
    newSessionToken,
    createSession,
    requestMeta,
    setSessionCookie,
    preLoginExpiry,
    resetFailedLogins,
    hasPasskey,
    writeAudit,
} from '~/v2/admin/lib';
import type { AuditResult } from '~/v2/admin/lib';
import {
    AUDIT_USERNAME_MAX_LENGTH,
    PASSWORD_BODY_MAX_BYTES,
    PASSWORD_MAX_LENGTH,
} from './constants.ts';

export const auth = createRouter();

// AI-written: per-IP limit on every auth write, before any body or database work
auth.use('*', adminAuthRateLimit);

auth.get('/', (c) => c.text('Authentication Requested'));

// Username & Password Challenge
auth.post(
    '/password',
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

        // AI-written: records this attempt as `auth.login` in the audit log
        const audit = (
            result: AuditResult,
            userId: string | null,
            details: Record<string, unknown>,
        ) =>
            writeAudit(db, {
                userId,
                username:
                    typeof username === 'string'
                        ? username.slice(0, AUDIT_USERNAME_MAX_LENGTH)
                        : null,
                action: 'auth.login',
                result,
                ip: metadata.ip,
                userAgent: metadata.userAgent,
                details,
            });

        // Ensure username and password are strings
        if (typeof username !== 'string' || typeof password !== 'string') {
            await audit('failure', null, { reason: 'malformed_request' });
            return new InvalidAttempt(c).withHaze(password, db).respond();
        }

        // Validate password length
        if ([...password].length > PASSWORD_MAX_LENGTH) {
            await audit('failure', null, { reason: 'password_too_long' });
            return new InvalidAttempt(c).withHaze(password, db).respond();
        }

        // Retrieve User Profile
        const user = await getUser(db, username);

        // Ensure user exists
        if (!user) {
            await audit('failure', null, { reason: 'unknown_user' });
            return new InvalidAttempt(c).withHaze(password, db).respond();
        }

        // Ensure user is not locked, this must come before password verification
        if (user.locked) {
            await audit('denied', user.id, { reason: 'locked' });
            return new InvalidAttempt(c).withHaze(password, db).respond();
        }

        // Ensure user is not disabled
        if (user.disabled) {
            await audit('denied', user.id, { reason: 'disabled' });
            return new InvalidAttempt(c).withHaze(password, db).respond();
        }

        // Verify password
        const validPassword = await verifyPassword(
            password,
            user.password_hash,
        );
        if (!validPassword) {
            await audit('failure', user.id, { reason: 'wrong_password' });
            return new InvalidAttempt(c).withProfile(db, user.id).respond();
        }

        // Ensure the password hasn't expired. This must come after verification, so
        // only someone who knows the password learns that it expired
        if (user.password_expired) {
            await audit('denied', user.id, { reason: 'password_expired' });
            return new InvalidAttempt(
                c,
                'Password expired, please contact the Administrator',
            ).respond();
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

            await audit('success', user.id, {
                next,
                replacedSession: previousSession !== null,
            });
            return next;
        });

        setSessionCookie(c, tokenHash.token, preLoginExpiry());
        return c.json({ next });
    },
);

const passkey = createRouter();

// Passkey mfa auth
// TEST STUB (AI-written, temporary): stands in for the passkey check so the frontend flow can be wired up.
// Send { "mfaToken": "123456" } to pass; anything else returns 401.
passkey.post('/verify', async (c) => {
    const { mfaToken: mfaToken } = await c.req
        .json<{ mfaToken?: string }>()
        .catch(() => ({ mfaToken: undefined }));

    if (mfaToken !== '123456')
        return c.json({ error: 'Invalid MFA code' }, 401);

    return c.json({ authenticated: true });
});

auth.route('/passkey', passkey);
