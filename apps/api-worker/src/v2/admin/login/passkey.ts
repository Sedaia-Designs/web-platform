import { createRouter } from '~/lib/router.ts';
import {
    AuditResult,
    getSession,
    getUser,
    getWebAuthnConfig,
    InvalidAttempt,
    listPasskeys,
    newSessionToken,
    readSessionHash,
    requestMeta,
    Role,
    saveChallenge,
    SessionRow,
    setSessionCookie,
    useAdminDatabase,
    writeAudit,
} from '~/v2/admin/lib';
import {
    IDLE_TIMEOUT_MINUTES,
    PASSKEY_BODY_MAX_BYTES,
} from '~/v2/admin/constants.ts';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { bodyLimit } from 'hono/body-limit';

export const passkey = createRouter();

/** Body of a successful `POST /login/passkey/verify`: the signed-in session. */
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
    // AI-written fix: a bad session isn't a wrong password, so none of these
    // count toward the account lockout (no `withProfile`)
    if (session.disabled || session.expired || session.revoked) {
        await audit('denied', session.user_id, { reason: 'session_invalid' });
        return new InvalidAttempt(c).respond();
    }
    if (session.stage !== 'password_verified') {
        await audit('denied', session.user_id, { reason: 'wrong_stage' });
        return new InvalidAttempt(c).respond();
    }

    // Ensure User doesn't need to reset their password. A missing user fails too
    const user = await getUser(db, session.username);
    if (!user) {
        await audit('failure', session.user_id, { reason: 'unknown_user' });
        return new InvalidAttempt(c).respond();
    }
    if (user.password_reset_required) {
        await audit('denied', user.id, { reason: 'reset_required' });
        return new InvalidAttempt(c).respond();
    }

    // Ensure the user has a passkey; without one they belong in enrollment
    const passkeys = await listPasskeys(db, session.user_id, false);
    if (passkeys.length === 0) {
        await audit('denied', session.user_id, { reason: 'no_passkeys' });
        return new InvalidAttempt(c).respond();
    }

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

    // AI-written fix: `saveChallenge` returns null when the session expired or
    // changed since it was loaded; stop here instead of sending unsaved options
    if (challenge === null) {
        await audit('denied', session.user_id, { reason: 'session_invalid' });
        return new InvalidAttempt(c).respond();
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
