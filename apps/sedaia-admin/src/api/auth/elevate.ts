import {
    startAuthentication,
    type AuthenticationResponseJSON,
    type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { ElevateResponse } from '@sedaia/types/api/v2/responses';
import { webAuthnErrorMessage } from '../login/webauthn';
import { adminRoute } from '../routes';
import { StepUpError } from './error';

/** Turns a failed elevate-step response into a message for the user. */
function elevateErrorMessage(
    res: Response,
    step: 'options' | 'verify',
): string {
    switch (res.status) {
        case 401:
            // The options step refuses a user without a device-bound passkey; the verify
            // step refuses a key that didn't check out, and uses up the challenge
            return step === 'options'
                ? 'The security key check could not start. It needs a registered security key.'
                : 'Your security key could not be verified. Try again.';
        case 413:
            return 'That request was too large.';
        case 429:
            return 'Too many attempts. Wait a minute, then try again.';
        default:
            return `Could not check your security key: ${res.status}`;
    }
}

/**
 * The sudo step-up with a device-bound passkey (the YubiKey): POST
 * /v2/admin/auth/elevate/options, the browser's passkey prompt, then POST
 * /v2/admin/auth/elevate/verify. The elevation lasts five minutes and never extends.
 *
 * Each call fetches new options, since a failed verify uses up the challenge. Not wrapped in
 * `guardSession`: a 401 here is a failed attempt, not necessarily an ended session.
 *
 * @throws {StepUpError} When the API refuses a step or the passkey prompt fails.
 */
export async function postElevate(): Promise<ElevateResponse> {
    const optionsRes = await fetch(adminRoute('/auth/elevate/options'), {
        method: 'POST',
        cache: 'no-store',
    });
    if (!optionsRes.ok) {
        throw new StepUpError(
            elevateErrorMessage(optionsRes, 'options'),
            optionsRes.status,
        );
    }
    const optionsJSON =
        (await optionsRes.json()) as PublicKeyCredentialRequestOptionsJSON;

    let credential: AuthenticationResponseJSON;
    try {
        credential = await startAuthentication({ optionsJSON });
    } catch (error) {
        // Status 0: the request never reached the API
        throw new StepUpError(
            webAuthnErrorMessage(error, 'Your security key could not be used.'),
            0,
        );
    }

    const verifyRes = await fetch(adminRoute('/auth/elevate/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
        cache: 'no-store',
    });
    if (!verifyRes.ok) {
        throw new StepUpError(
            elevateErrorMessage(verifyRes, 'verify'),
            verifyRes.status,
        );
    }
    return (await verifyRes.json()) as ElevateResponse;
}
