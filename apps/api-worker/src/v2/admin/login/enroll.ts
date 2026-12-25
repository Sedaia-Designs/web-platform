// region Imports
import type {
    ErrorResponse,
    PasskeyResponse,
} from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import {
    Audit,
    clearChallengeOnFailure,
    getPendingChallenge,
    getSession,
    getUser,
    getWebAuthnConfig,
    insertPasskey,
    InvalidAttempt,
    listPasskeys,
    newSessionToken,
    promoteSession,
    requestMeta,
    requireStage,
    saveChallenge,
    sessionPublicId,
    setSessionCookie,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
    generateRegistrationOptions,
    type RegistrationResponseJSON,
    verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {
    IDLE_TIMEOUT_MINUTES,
    PASSKEY_BODY_MAX_BYTES,
} from '~/v2/admin/constants.ts';
import { bodyLimit } from 'hono/body-limit';
// endregion

/**
 * First passkey registration, under `/v2/admin/login/enroll`. Stage 1 only, for a
 * user who has reset their temporary password and has no passkey yet.
 *
 * - `POST /options`: the options for `startRegistration()`
 * - `POST /verify`: checks the browser's answer, `{ credential }`, saves the passkey,
 *   moves the session to stage 2 under a new token and answers `PasskeyResponse`
 */
export const enroll = createRouter();
enroll.use('*', requireStage('password_verified'));

// region Enrollment options
enroll.post('/options', async (c) => {
    // region Request Info
    const db = await useAdminDatabase(c);
    const metadata = requestMeta(c);
    const { session, hash } = c.get('adminSession')!;
    // endregion
    // region Audit Setup
    const audit = new Audit({
        db,
        username: session.username,
        userId: session.user_id,
        action: 'auth.enroll.options',
        ip: metadata.ip,
        userAgent: metadata.userAgent,
        sessionId: await sessionPublicId(hash),
    });
    // endregion
    // region Load User
    const user = await getUser(db, session.username);
    if (user === null) {
        return audit.fail('failure', new InvalidAttempt(c), {
            reason: 'unknown_user',
        });
    }
    if (user.password_reset_required) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'reset_required',
        });
    }
    // endregion
    // region Check for Existing Passkeys
    const passkeys = await listPasskeys(db, user.id, false);
    if (passkeys.length > 0) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'already_enrolled',
        });
    }
    // endregion
    // region Build Options
    const rp = getWebAuthnConfig(c.env);
    const options = await generateRegistrationOptions({
        rpName: rp.rpName,
        rpID: rp.rpID,
        userName: user.username,
        userDisplayName: user.display_name,
        userID: new Uint8Array(user.webauthn_user_handle),
        attestationType: 'none',
        authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'required',
        },
    });
    // endregion
    // region Setup Challenge
    const challenge = await saveChallenge(
        db,
        hash,
        options.challenge,
        'password_verified',
    );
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
// region Verify Passkey enrollment
enroll.post(
    '/verify',
    // A failed verify uses up the challenge
    clearChallengeOnFailure('password_verified'),
    bodyLimit({
        maxSize: PASSKEY_BODY_MAX_BYTES,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    }),
    async (c) => {
        // region Request Info
        const body: unknown = await c.req.json().catch(() => null);
        const { credential } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { credential?: unknown };

        const metadata = requestMeta(c);
        const { session, hash } = c.get('adminSession')!;
        const db = await useAdminDatabase(c);
        // endregion
        // region Audit Setup
        const audit = new Audit({
            db,
            username: session.username,
            userId: session.user_id,
            action: 'auth.enroll',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
            sessionId: await sessionPublicId(hash),
        });
        // endregion
        // region Check Credentials
        if (typeof credential !== 'object' || credential === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'malformed_request',
            });
        }
        // endregion
        // region Load User
        const user = await getUser(db, session.username);
        if (user === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'unknown_user',
            });
        }
        if (user.password_reset_required) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'reset_required',
            });
        }
        // endregion
        // region Check for Existing Passkeys
        const passkeys = await listPasskeys(db, user.id, false);
        if (passkeys.length > 0) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'already_enrolled',
            });
        }
        // endregion
        // region Get Challenge
        const challenge = await getPendingChallenge(
            db,
            hash,
            'password_verified',
        );
        if (challenge == null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'no_challenge',
            });
        }
        // endregion
        // region Verify
        // The token the session moves to once the passkey is saved
        const newToken = await newSessionToken();
        const rp = getWebAuthnConfig(c.env);

        // verifyRegistrationResponse throws on most failures (bad shape, wrong
        // challenge, origin or RP ID, no user verification). The error goes to
        // the audit log; the client only gets InvalidAttempt.
        let info;
        try {
            const verify = await verifyRegistrationResponse({
                response: credential as RegistrationResponseJSON,
                expectedChallenge: challenge.pending_challenge,
                expectedOrigin: rp.origin,
                expectedRPID: rp.rpID,
                requireUserVerification: true,
            });
            if (!verify.verified) throw new Error('Registration not verified');
            info = verify.registrationInfo;
        } catch (error) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'verification_failed',
                error: error instanceof Error ? error.message : String(error),
            });
        }
        // endregion
        // region Save Passkey and Promote Session
        // Taken from the verified result, never the request body. The BE flag
        // (multiDevice), not BS (credentialBackedUp), which can change.
        const credentialId = info.credential.id;
        const backupEligible = info.credentialDeviceType === 'multiDevice';

        // Promote first: it matches only while the challenge is pending, so a
        // concurrent request gets null and never inserts a key
        let promoted;
        try {
            promoted = await transaction(db, async () => {
                const promote = await promoteSession(
                    db,
                    hash,
                    challenge.pending_challenge,
                    newToken.hash,
                );
                if (promote === null) return null;

                await insertPasskey(db, {
                    credentialId,
                    userId: session.user_id,
                    publicKeyCose: info.credential.publicKey,
                    signCount: info.credential.counter,
                    transports: info.credential.transports ?? [],
                    backupEligible,
                    nickname: null,
                });
                // The session continues under the new token
                audit.setSessionId(await sessionPublicId(newToken.hash));
                await audit.success({ credentialId, backupEligible });
                return promote;
            });
        } catch (error) {
            // credential_id is the primary key: with 'none' attestation a client
            // can send an id another user already registered
            if ((error as { code?: unknown }).code === '23505') {
                return audit.fail('denied', new InvalidAttempt(c), {
                    reason: 'credential_taken',
                });
            }
            throw error;
        }
        if (promoted === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'challenge_used',
            });
        }
        // endregion
        // region Respond
        // The response and cookie come from the promoted session, which has the
        // signed-in expiry times
        const signedIn = await getSession(
            db,
            newToken.hash,
            IDLE_TIMEOUT_MINUTES,
        );
        if (signedIn === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'no_session',
            });
        }

        setSessionCookie(c, newToken.token, signedIn.absolute_expires_at);
        return c.json<PasskeyResponse>({
            username: signedIn.username,
            displayName: signedIn.display_name,
            role: signedIn.role,
            idleExpiresAt: signedIn.idle_expires_at.toISOString(),
            absoluteExpiresAt: signedIn.absolute_expires_at.toISOString(),
        });
        // endregion
    },
);
// endregion
