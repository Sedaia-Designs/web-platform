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
    verifyPasskeyRegistration,
} from '~/v2/admin/lib';
import { generateRegistrationOptions } from '@simplewebauthn/server';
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
 * - `POST /options`: the options for `startRegistration()`. Sudoers and root are asked for
 *   a security key, as their step-up takes only device-bound passkeys.
 * - `POST /verify`: checks the browser's answer, `{ credential }`, saves the passkey,
 *   moves the session to stage 2 under a new token and answers `PasskeyResponse`. Refused
 *   with 409 for a sudoer's or root's synced passkey: otherwise their first key could never
 *   step up, and a stolen session and password could later add one that does.
 */
export const enroll = createRouter();

/** The 409 a sudoer or root gets for a synced first passkey. */
const SECURITY_KEY_REQUIRED =
    'Your role needs a security key, such as a YubiKey, not a synced passkey';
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
        // Hints the browser to a security key; the verify route enforces it
        ...(session.role !== 'user' && {
            preferredAuthenticatorType: 'securityKey' as const,
        }),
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
        const verified = await verifyPasskeyRegistration(
            c.env,
            credential,
            challenge.pending_challenge,
        );
        if ('error' in verified) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'verification_failed',
                error: verified.error,
            });
        }
        const { passkey } = verified;
        const { credentialId, backupEligible } = passkey;
        if (session.role !== 'user' && backupEligible) {
            return audit.fail(
                'denied',
                new InvalidAttempt(c, SECURITY_KEY_REQUIRED, 409),
                { reason: 'synced_not_allowed', credentialId },
            );
        }
        // endregion
        // region Save Passkey and Promote Session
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
                    ...passkey,
                    userId: session.user_id,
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
