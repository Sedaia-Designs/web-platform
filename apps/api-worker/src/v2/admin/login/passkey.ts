// region Imports
import { createRouter } from '~/lib/router.ts';
import {
    Audit,
    clearChallengeOnFailure,
    getPasskey,
    getPendingChallenge,
    getSession,
    getUser,
    getWebAuthnConfig,
    InvalidAttempt,
    listPasskeys,
    newSessionToken,
    promoteSession,
    readSessionHash,
    requestMeta,
    AccountRole,
    saveChallenge,
    setSessionCookie,
    transaction,
    updatePasskeyCounter,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
    IDLE_TIMEOUT_MINUTES,
    PASSKEY_BODY_MAX_BYTES,
} from '~/v2/admin/constants.ts';
import {
    type AuthenticationResponseJSON,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { bodyLimit } from 'hono/body-limit';
// endregion

/**
 * The passkey step, under `/v2/admin/login/passkey`. Needs a stage 1 session whose
 * password doesn't need resetting and which has at least one passkey.
 *
 * - `POST /options`: the challenge for `startAuthentication()`
 * - `POST /verify`: checks the browser's answer, `{ credential }`, moves the session
 *   to stage 2 under a new token and answers {@link PasskeyResponse}
 */
export const passkey = createRouter();

// region Types
/** Body of a successful `POST /login/passkey/verify`: the signed-in session. */
export interface PasskeyResponse {
    username: string;
    displayName: string;
    role: AccountRole;
    /** ISO time the session signs out without activity. */
    idleExpiresAt: string;
    /** ISO time the session ends however active it is. */
    absoluteExpiresAt: string;
}
// endregion

// region Passkey Options
// Passkey Options: the challenge for the browser's startAuthentication()
passkey.post('/options', async (c) => {
    // region Request Info
    const metadata = requestMeta(c);
    const sessionHash = await readSessionHash(c);

    // Open the database first: every attempt is audit-logged
    const db = await useAdminDatabase(c);
    // endregion
    // region Audit Setup
    // Records this request as `auth.passkey.options`; the user is set once it is known
    const audit = new Audit({
        db,
        action: 'auth.passkey.options',
        ip: metadata.ip,
        userAgent: metadata.userAgent,
    });
    // endregion
    // region Load Session
    // Ensure there is a session cookie; without one the request is in stage 0
    if (!sessionHash) {
        return audit.fail('failure', new InvalidAttempt(c), {
            reason: 'no_session',
        });
    }

    // Load and verify session details
    const session = await getSession(db, sessionHash, IDLE_TIMEOUT_MINUTES);
    if (session === null) {
        return audit.fail('failure', new InvalidAttempt(c), {
            reason: 'no_session',
        });
    }

    // Every entry from here on belongs to the session's user
    audit.setUserId(session.user_id);

    // A bad session isn't a wrong password, so none of these
    // count toward the account lockout (no `withProfile`)
    if (session.disabled || session.expired || session.revoked) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'session_invalid',
        });
    }
    if (session.stage !== 'password_verified') {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'wrong_stage',
        });
    }
    // endregion
    // region Load User
    // Ensure User doesn't need to reset their password. A missing user fails too
    const user = await getUser(db, session.username);
    if (!user) {
        return audit.fail('failure', new InvalidAttempt(c), {
            reason: 'unknown_user',
        });
    }
    if (user.password_reset_required) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'reset_required',
        });
    }

    // Ensure the user has a passkey; without one they belong in enrollment
    const passkeys = await listPasskeys(db, session.user_id, false);
    if (passkeys.length === 0) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'no_passkeys',
        });
    }
    // endregion
    // region Build Options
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

    // `saveChallenge` returns null when the session expired or
    // changed since it was loaded; stop here instead of sending unsaved options
    if (challenge === null) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'session_invalid',
        });
    }

    await audit.success();
    return c.json(options);
    // endregion
});
// endregion

// region Passkey Verify
// Passkey Verify: checks startAuthentication()'s answer and signs the session in
passkey.post(
    // region Params
    '/verify',
    // A failed verify uses up the challenge
    clearChallengeOnFailure('password_verified'),
    // Refuse oversized bodies before parsing them
    bodyLimit({
        maxSize: PASSKEY_BODY_MAX_BYTES,
        onError: (c) => c.json({ error: 'Request too large' }, 413),
    }),
    // endregion
    async (c) => {
        // region Request Info
        // A body that isn't a JSON object counts as having no fields.
        const body: unknown = await c.req.json().catch(() => null);
        const { credential } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { credential?: unknown };
        const metadata = requestMeta(c);
        const sessionHash = await readSessionHash(c);

        // Open the database first: every attempt is audit-logged, even malformed ones
        const db = await useAdminDatabase(c);
        // endregion
        // region Audit Setup
        // Records this request as `auth.passkey`; the user is set once it is known
        const audit = new Audit({
            db,
            action: 'auth.passkey',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
        });
        // endregion
        // region Validate Request
        // Ensure there is a session cookie; without one the request is in stage 0
        if (!sessionHash) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'no_session',
            });
        }

        // Ensure the credential is an object (startAuthentication()'s JSON)
        if (typeof credential !== 'object' || credential === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'malformed_request',
            });
        }

        // The credential id reaches the stored-key lookup, so it must
        // be a string. verifyAuthenticationResponse checks the rest of the shape.
        if (!('id' in credential) || typeof credential.id !== 'string') {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'malformed_request',
            });
        }
        const response = credential as AuthenticationResponseJSON;
        const credentialId = credential.id;
        // endregion
        // region Load Challenge
        // The token the session moves to once the passkey verifies
        const newToken = await newSessionToken();

        const challenge = await getPendingChallenge(
            db,
            sessionHash,
            'password_verified',
        );
        if (challenge === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'no_challenge',
            });
        }

        // Every entry from here on belongs to the challenge's user
        audit.setUserId(challenge.user_id);

        // GetPasskey filters on the challenge's user, so the passkey
        // must belong to whoever passed the password step
        const stored = await getPasskey(db, credential.id, challenge.user_id);
        if (stored === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'unknown_credential',
            });
        }
        // endregion
        // region Verify Passkey
        const rp = getWebAuthnConfig(c.env);

        // VerifyAuthenticationResponse throws on most failures (bad
        // signature, wrong origin or challenge, counter going backwards). The
        // error goes to the audit log; the client only gets InvalidAttempt.
        let authInfo;
        try {
            const verify = await verifyAuthenticationResponse({
                response,
                expectedChallenge: challenge.pending_challenge,
                expectedOrigin: rp.origin,
                expectedRPID: rp.rpID,
                credential: {
                    id: credential.id,
                    publicKey: new Uint8Array(stored.public_key_cose),
                    counter: stored.sign_count,
                    transports: stored.transports,
                },
                requireUserVerification: true,
            });
            if (!verify.verified) throw new Error('Passkey not verified');
            authInfo = verify.authenticationInfo;
        } catch (error) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'verification_failed',
                error: error instanceof Error ? error.message : String(error),
            });
        }
        // endregion
        // region Promote Session
        // Promote, store the counter and audit together. A null
        // promotion means someone else used the challenge first.
        const promoted = await transaction(db, async () => {
            const promote = await promoteSession(
                db,
                sessionHash,
                challenge.pending_challenge,
                newToken.hash,
            );
            if (promote === null) return null;

            await updatePasskeyCounter(db, credentialId, authInfo.newCounter);
            await audit.success({ credentialId });
            return promote;
        });
        if (promoted === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'challenge_used',
            });
        }

        // The response and cookie come from the promoted session,
        // which has the signed-in expiry times
        const session = await getSession(
            db,
            newToken.hash,
            IDLE_TIMEOUT_MINUTES,
        );
        if (session === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'no_session',
            });
        }

        setSessionCookie(c, newToken.token, session.absolute_expires_at);
        return c.json<PasskeyResponse>({
            username: session.username,
            displayName: session.display_name,
            role: session.role,
            idleExpiresAt: session.idle_expires_at.toISOString(),
            absoluteExpiresAt: session.absolute_expires_at.toISOString(),
        });
        // endregion
    },
);
// endregion
