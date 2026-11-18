import { bodyLimit } from 'hono/body-limit';
import {generateAuthenticationOptions, PublicKeyCredentialRequestOptionsJSON} from '@simplewebauthn/server';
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
    writeAudit, getSession, listPasskeys, getWebAuthnConfig, saveChallenge,
} from '~/v2/admin/lib';
import type { AuditResult, Role, SessionRow } from '~/v2/admin/lib';
import {
    AUDIT_USERNAME_MAX_LENGTH, IDLE_TIMEOUT_MINUTES,
    PASSKEY_BODY_MAX_BYTES,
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

// AI-written at the user's request: scaffolds only (initializers, audit, response).
// The passkey logic itself is left to write by hand.

const passkey = createRouter();

/** Body of a successful `POST /auth/passkey/verify`: the signed-in session. */
export interface PasskeyResponse {
    username: string;
    displayName: string;
    role: Role;
    /** ISO time the session signs out without activity. */
    idleExpiresAt: string;
    /** ISO time the session ends however active it is. */
    absoluteExpiresAt: string;
}

// Passkey Options: the challenge for the browser's startAuthentication()
passkey.post('/options', async (c) => {
    const metadata = requestMeta(c);
    const sessionHash = await readSessionHash(c);

    // Open the database first: every attempt is audit-logged
    const db = await useAdminDatabase(c);

    // AI-written: records this request as `auth.passkey.options` in the audit log
    const audit = (
        result: AuditResult,
        userId: string | null,
        details: Record<string, unknown>,
    ) =>
        writeAudit(db, {
            userId,
            username: null,
            action: 'auth.passkey.options',
            result,
            ip: metadata.ip,
            userAgent: metadata.userAgent,
            details,
        });

    // Ensure there is a pre-login session cookie
    if (!sessionHash) {
        await audit('failure', null, { reason: 'no_session' });
        return new InvalidAttempt(c).respond();
    }

    // Load and verify session details
    const session = await getSession(db, sessionHash, IDLE_TIMEOUT_MINUTES);
    if (session === null) {
        await audit('failure', null, { reason: 'no_session' });
        return new InvalidAttempt(c).respond();
    }
    if (session.disabled || session.expired || session.revoked) {
        await audit('denied', session.user_id, { reason: 'session_invalid' });
        return new InvalidAttempt(c).withProfile(db, session.user_id).respond();
    }
    if (session.stage != 'password_verified') {
        await audit('denied', session.user_id, { reason: 'wrong_stage' });
        return new InvalidAttempt(c).withProfile(db, session.user_id).respond();
    }

    // Ensure User doesn't need to reset their password
    const user = await getUser(db, session.username);
    if (user?.password_reset_required) {
        await audit('denied', user.id, { reason: 'reset_required' });
        return new InvalidAttempt(c).withProfile(db, user.id).respond();
    }

    const passkeys = await listPasskeys(db, session.user_id, false);

    const rp = getWebAuthnConfig(c.env);

    const options = await generateAuthenticationOptions({
        rpID: rp.rpID,
        allowCredentials: passkeys.map((p) => ({
            id: p.credential_id,
            transports: p.transports,
        })),
        userVerification: 'required',
    });

    const challenge = await saveChallenge(
        db,
        sessionHash,
        options.challenge,
        'password_verified',
    );

    if (challenge !== 'string') {
        await audit('denied', session.user_id, { reason: 'session_invalid' });
    }

    await audit('success', session.user_id, {});
    return c.json(options);
});

// Passkey Verify: checks startAuthentication()'s answer and signs the session in
passkey.post(
    '/verify',
    // AI-written: refuse oversized bodies before parsing them
    bodyLimit({
        maxSize: PASSKEY_BODY_MAX_BYTES,
        onError: (c) => c.json({ error: 'Request too large' }, 413),
    }),
    async (c) => {
        // Extract constants from the request. A body that isn't a JSON object
        // counts as having no fields.
        const body: unknown = await c.req.json().catch(() => null);
        const { credential } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { credential?: unknown };
        const metadata = requestMeta(c);
        const sessionHash = await readSessionHash(c);

        // Open the database first: every attempt is audit-logged, even malformed ones
        const db = await useAdminDatabase(c);

        // AI-written: records this attempt as `auth.passkey` in the audit log
        const audit = (
            result: AuditResult,
            userId: string | null,
            details: Record<string, unknown>,
        ) =>
            writeAudit(db, {
                userId,
                username: null,
                action: 'auth.passkey',
                result,
                ip: metadata.ip,
                userAgent: metadata.userAgent,
                details,
            });

        // Ensure there is a pre-login session cookie
        if (!sessionHash) {
            await audit('failure', null, { reason: 'no_session' });
            return new InvalidAttempt(c).respond();
        }

        // Ensure the credential is an object (startAuthentication()'s JSON)
        if (typeof credential !== 'object' || credential === null) {
            await audit('failure', null, { reason: 'malformed_request' });
            return new InvalidAttempt(c).respond();
        }

        // The token the session moves to once the passkey verifies
        const newToken = await newSessionToken();

        // TODO (handwritten): verify the passkey and promote the session, then load
        // it with getSession(db, newToken.hash, IDLE_TIMEOUT_MINUTES) in place of
        // the `null` below. Until then this route always fails closed.
        const session = null as SessionRow | null;

        if (!session) {
            await audit('failure', null, { reason: 'not_implemented' });
            return new InvalidAttempt(c).respond();
        }

        setSessionCookie(c, newToken.token, session.absolute_expires_at);
        return c.json<PasskeyResponse>({
            username: session.username,
            displayName: session.display_name,
            role: session.role,
            idleExpiresAt: session.idle_expires_at.toISOString(),
            absoluteExpiresAt: session.absolute_expires_at.toISOString(),
        });
    },
);

auth.route('/passkey', passkey);
