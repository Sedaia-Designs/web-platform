// The WebAuthn relying party settings for admin passkeys.
//
//     const rp = getWebAuthnConfig(c.env);
//     await generateAuthenticationOptions({ rpID: rp.rpID, … });
//     await verifyAuthenticationResponse({ expectedRPID: rp.rpID, expectedOrigin: rp.origin, … });
//     await generateRegistrationOptions({ rpID: rp.rpID, rpName: rp.rpName, … });
//
// Production values are wrangler vars in wrangler.jsonc; local dev overrides them in
// services/api-worker/.env (see .env.example).

import type { NewPasskey } from '@sedaia/types/database';
import {
    type RegistrationResponseJSON,
    verifyRegistrationResponse,
} from '@simplewebauthn/server';

/** The relying party, ready to pass to `@simplewebauthn/server`. */
export interface WebAuthnConfig {
    /** The admin app's host, such as `admin.sedaia-designs.org`. `rpID` / `expectedRPID`. */
    rpID: string;
    /** Name shown by the browser when registering a passkey. `rpName`. */
    rpName: string;
    /** The admin app's origin, such as `https://admin.sedaia-designs.org`. `expectedOrigin`. */
    origin: string;
}

/** The Worker bindings {@link getWebAuthnConfig} reads. */
type WebAuthnEnv = Pick<
    Env,
    'WEBAUTHN_RP_ID' | 'WEBAUTHN_ORIGIN' | 'WEBAUTHN_RP_NAME'
>;

/** A bare lowercase DNS host name: no scheme, port, path or trailing dot. */
const HOSTNAME =
    /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/**
 * Reads and checks the relying party settings.
 *
 * Fails closed: it throws instead of guessing when a value is missing or the values
 * don't fit together, so a passkey is never checked against the wrong site. The
 * error handler turns the throw into a 500.
 *
 * @param env The Worker's bindings, `c.env`.
 * @return The settings for `@simplewebauthn/server`.
 * @throws Error When a value is missing, malformed, or the origin isn't on the RP ID.
 */
export function getWebAuthnConfig(env: WebAuthnEnv): WebAuthnConfig {
    const rpID = env.WEBAUTHN_RP_ID?.trim();
    const rpName = env.WEBAUTHN_RP_NAME?.trim();
    const origin = env.WEBAUTHN_ORIGIN?.trim();

    if (!rpID || !HOSTNAME.test(rpID)) {
        throw new Error('WEBAUTHN_RP_ID must be a bare lowercase host name');
    }
    if (!rpName) {
        throw new Error('WEBAUTHN_RP_NAME is not set');
    }

    let url: URL;
    try {
        url = new URL(origin ?? '');
    } catch {
        throw new Error('WEBAUTHN_ORIGIN is not a valid URL');
    }
    // An origin is scheme, host and port only: no path, query or trailing slash.
    if (url.origin !== origin) {
        throw new Error('WEBAUTHN_ORIGIN must be an origin, like https://host');
    }
    // Browsers only allow WebAuthn over HTTPS, or plain HTTP on localhost.
    const local = url.hostname === 'localhost';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
        throw new Error(
            'WEBAUTHN_ORIGIN must use https (http only on localhost)',
        );
    }
    // The RP ID must be the origin's host or a parent domain of it.
    if (url.hostname !== rpID && !url.hostname.endsWith(`.${rpID}`)) {
        throw new Error(
            'WEBAUTHN_ORIGIN must be on WEBAUTHN_RP_ID or a subdomain of it',
        );
    }

    return { rpID, rpName, origin };
}

/** A registration that passed {@link verifyPasskeyRegistration}, ready for `insertPasskey`. */
export type VerifiedPasskey = Omit<NewPasskey, 'userId' | 'nickname'>;

/**
 * Checks a browser's answer to `startRegistration()`, for first enrollment and the
 * account page alike: the challenge, origin, RP ID and user verification.
 *
 * `verifyRegistrationResponse` throws on most failures (bad shape, wrong challenge,
 * origin or RP ID, no user verification). The message is returned for the audit log;
 * the client should only get `InvalidAttempt`.
 *
 * @param env The Worker's bindings, `c.env`.
 * @param credential The `credential` field of the request, already checked to be an object.
 * @param expectedChallenge The challenge the options carried, without any mark.
 * @return The passkey's fields, or `{ error }` when it fails.
 * @throws Error When the relying party is misconfigured, see {@link getWebAuthnConfig}.
 */
export async function verifyPasskeyRegistration(
    env: WebAuthnEnv,
    credential: object,
    expectedChallenge: string,
): Promise<{ passkey: VerifiedPasskey } | { error: string }> {
    const rp = getWebAuthnConfig(env);
    let info;
    try {
        const verify = await verifyRegistrationResponse({
            response: credential as RegistrationResponseJSON,
            expectedChallenge,
            expectedOrigin: rp.origin,
            expectedRPID: rp.rpID,
            requireUserVerification: true,
        });
        if (!verify.verified) throw new Error('Registration not verified');
        info = verify.registrationInfo;
    } catch (error) {
        return {
            error: error instanceof Error ? error.message : String(error),
        };
    }
    // Taken from the verified result, never the request body. The BE flag
    // (multiDevice), not BS (credentialBackedUp), which can change.
    return {
        passkey: {
            credentialId: info.credential.id,
            publicKeyCose: info.credential.publicKey,
            signCount: info.credential.counter,
            transports: info.credential.transports ?? [],
            backupEligible: info.credentialDeviceType === 'multiDevice',
        },
    };
}
