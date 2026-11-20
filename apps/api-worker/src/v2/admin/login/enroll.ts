// region Imports
import { createRouter } from '~/lib/router.ts';
import {
    Audit, getPendingChallenge,
    getUser,
    getWebAuthnConfig,
    InvalidAttempt,
    listPasskeys, newSessionToken,
    requestMeta,
    requireStage,
    saveChallenge,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
    generateRegistrationOptions,
    RegistrationResponseJSON,
    verifyRegistrationResponse
} from '@simplewebauthn/server';
import { PASSKEY_BODY_MAX_BYTES } from '~/v2/admin/constants.ts';
import { bodyLimit } from 'hono/body-limit';
// endregion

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
    bodyLimit({
        maxSize: PASSKEY_BODY_MAX_BYTES,
        onError: (c) => c.json({ error: 'Request too large' }, 413),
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
            return audit.fail('failure', new InvalidAttempt(c),{
                reason: 'no_challenge',
            });
        }
        // endregion
        // region Verify
        const newToken = newSessionToken();

        await audit.success();
        return c.json({});
        // endregion
    },
);
// endregion
