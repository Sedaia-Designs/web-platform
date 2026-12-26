import {
    startRegistration,
    type PublicKeyCredentialCreationOptionsJSON,
    type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import type { PasskeyResponse } from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { LoginError } from './error';
import { webAuthnErrorMessage } from './webauthn';

/** Turns a failed enrollment response into a message for the user. */
function enrollErrorMessage(res: Response): string {
    switch (res.status) {
        case 401:
            // The API answers every enrollment failure the same way; the most common
            // cause is the five-minute pre-login session running out
            return 'Passkey registration failed. Start over and sign in again.';
        case 409:
            // Sudoers and root: the step-up takes only device-bound keys
            return 'Your role needs a security key, such as a YubiKey, not a passkey synced by your password manager. Try again with a security key.';
        case 413:
            return 'That request was too large.';
        case 429:
            return 'Too many sign-in attempts. Wait a minute, then try again.';
        default:
            return `Could not register the passkey: ${res.status}`;
    }
}

/**
 * The first passkey enrollment, after a step that answered `enroll-passkey`:
 * POST /v2/admin/login/enroll/options, the browser's passkey creation prompt, then
 * POST /v2/admin/login/enroll/verify. On success the API saves the passkey and replaces
 * the pre-login cookie with the signed-in session cookie.
 *
 * @throws {LoginError} When the API refuses a step or the passkey prompt fails.
 */
export async function postEnrollPasskey(): Promise<PasskeyResponse> {
    const optionsRes = await fetch(adminRoute('/login/enroll/options'), {
        method: 'POST',
        cache: 'no-store',
    });
    if (!optionsRes.ok) {
        throw new LoginError(enrollErrorMessage(optionsRes), optionsRes.status);
    }
    const optionsJSON =
        (await optionsRes.json()) as PublicKeyCredentialCreationOptionsJSON;

    let credential: RegistrationResponseJSON;
    try {
        credential = await startRegistration({ optionsJSON });
    } catch (error) {
        // Status 0: the request never reached the API
        throw new LoginError(
            webAuthnErrorMessage(
                error,
                'Your passkey could not be registered.',
            ),
            0,
        );
    }

    const verifyRes = await fetch(adminRoute('/login/enroll/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
        cache: 'no-store',
    });
    if (!verifyRes.ok) {
        throw new LoginError(enrollErrorMessage(verifyRes), verifyRes.status);
    }
    return (await verifyRes.json()) as PasskeyResponse;
}
