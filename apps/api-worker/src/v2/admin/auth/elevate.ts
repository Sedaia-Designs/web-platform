// Ported and adapted from login/passkey.ts.
// Mounted by auth/index.ts, which applies requireSession() and the rate limit.
// region Imports
import type {
    ElevateResponse,
    ErrorResponse,
} from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import {
    Audit,
    clearChallengeOnFailure,
    elevateSession,
    getPasskey,
    getPendingChallenge,
    getWebAuthnConfig,
    InvalidAttempt,
    listPasskeys,
    requestMeta,
    sessionPublicId,
    saveChallenge,
    transaction,
    updatePasskeyCounter,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { PASSKEY_BODY_MAX_BYTES } from '~/v2/admin/constants.ts';
import {
    type AuthenticationResponseJSON,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { bodyLimit } from 'hono/body-limit';
// endregion

/**
 * The sudo step-up, under `/v2/admin/auth/elevate`: a fresh check with a device-bound
 * passkey (the YubiKey) that lets `requireElevated` routes through for
 * `ELEVATION_DURATION_MINUTES`.
 *
 * - `POST /options`: the challenge for `startAuthentication()`, offering only
 *   non-syncable keys
 * - `POST /verify`: checks the browser's answer, `{ credential }`, and answers
 *   {@link ElevateResponse}
 */
export const elevate = createRouter();

// region Options
// Elevate Options: the step-up challenge, offering device-bound passkeys only
elevate.post('/options', async (c) => {
    // region Request Info
    const { session, hash } = c.get('adminSession')!;
    const metadata = requestMeta(c);
    const db = await useAdminDatabase(c);
    // endregion
    // region Audit Setup
    const audit = new Audit({
        db,
        userId: session.user_id,
        username: session.username,
        action: 'auth.elevate.options',
        ip: metadata.ip,
        userAgent: metadata.userAgent,
        sessionId: await sessionPublicId(hash),
    });
    // endregion
    // region Load Passkeys
    // Only non-syncable keys (the YubiKey) can elevate
    const passkeys = await listPasskeys(db, session.user_id, true);
    if (passkeys.length === 0) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'no_device_bound_passkeys',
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

    // `null` when the session was revoked or expired since requireSession loaded it
    const challenge = await saveChallenge(
        db,
        hash,
        options.challenge,
        'authenticated',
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

// region Verify
// Elevate Verify: checks startAuthentication()'s answer and elevates the session
elevate.post(
    // region Params
    '/verify',
    // A failed verify uses up the challenge
    clearChallengeOnFailure('authenticated'),
    bodyLimit({
        maxSize: PASSKEY_BODY_MAX_BYTES,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    }),
    // endregion
    async (c) => {
        // region Request Info
        // A body that isn't a JSON object counts as having no fields
        const body: unknown = await c.req.json().catch(() => null);
        const { credential } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { credential?: unknown };
        const { session, hash } = c.get('adminSession')!;
        const metadata = requestMeta(c);
        const db = await useAdminDatabase(c);
        // endregion
        // region Audit Setup
        const audit = new Audit({
            db,
            userId: session.user_id,
            username: session.username,
            action: 'auth.elevate',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
            sessionId: await sessionPublicId(hash),
        });
        // endregion
        // region Validate Request
        // Ensure the credential is an object (startAuthentication()'s JSON)
        if (typeof credential !== 'object' || credential === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'malformed_request',
            });
        }

        // The credential id reaches the stored-key lookup, so it must be a string.
        // verifyAuthenticationResponse checks the rest of the shape.
        if (!('id' in credential) || typeof credential.id !== 'string') {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'malformed_request',
            });
        }
        const response = credential as AuthenticationResponseJSON;
        const credentialId = credential.id;
        // endregion
        // region Load Challenge
        const challenge = await getPendingChallenge(db, hash, 'authenticated');
        if (challenge === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'no_challenge',
            });
        }

        // getPasskey filters on the session's user, so the key must be their own
        const stored = await getPasskey(db, credentialId, session.user_id);
        if (stored === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'unknown_credential',
            });
        }

        // allowCredentials is only a hint to the browser: refuse a syncable key here
        if (stored.backup_eligible) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'not_device_bound',
                credentialId,
            });
        }
        // endregion
        // region Verify Passkey
        const rp = getWebAuthnConfig(c.env);

        // verifyAuthenticationResponse throws on most failures (bad signature, wrong
        // origin or challenge, counter going backwards). The error goes to the audit
        // log; the client only gets InvalidAttempt.
        let authInfo;
        try {
            const verify = await verifyAuthenticationResponse({
                response,
                expectedChallenge: challenge.pending_challenge,
                expectedOrigin: rp.origin,
                expectedRPID: rp.rpID,
                credential: {
                    id: credentialId,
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
        // region Elevate Session
        // Elevate, store the counter and audit together. A null elevation means
        // someone else used the challenge first.
        const elevatedUntil = await transaction(db, async () => {
            const until = await elevateSession(
                db,
                hash,
                challenge.pending_challenge,
            );
            if (until === null) return null;

            await updatePasskeyCounter(db, credentialId, authInfo.newCounter);
            await audit.success({ credentialId });
            return until;
        });
        if (elevatedUntil === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'challenge_used',
            });
        }

        return c.json<ElevateResponse>({
            elevatedUntil: elevatedUntil.toISOString(),
        });
        // endregion
    },
);
// endregion
