import {
    startAuthentication,
    type AuthenticationResponseJSON,
    type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { AccountRole } from '@sedaia/types/database';
import { api } from '../routes';
import { LoginError } from './error';

/** Body of a successful `POST /v2/admin/login/passkey/verify`: the signed-in session. */
export interface PasskeyResponse {
    username: string;
    displayName: string;
    role: AccountRole;
    /** ISO time the session signs out without activity. */
    idleExpiresAt: string;
    /** ISO time the session ends however active it is. */
    absoluteExpiresAt: string;
}

/** Turns a failed passkey-step response into a message for the user. */
function passkeyErrorMessage(res: Response): string {
    switch (res.status) {
        case 401:
            // The API answers every passkey failure the same way; the most common
            // cause is the five-minute pre-login session running out
            return 'Passkey sign-in failed. Start over and sign in again.';
        case 413:
            return 'That request was too large.';
        case 429:
            return 'Too many sign-in attempts. Wait a minute, then try again.';
        default:
            return `Could not sign in: ${res.status}`;
    }
}

/** Turns an error from the browser's passkey prompt into a message for the user. */
function webAuthnErrorMessage(error: unknown): string {
    if (error instanceof Error) {
        switch (error.name) {
            case 'NotAllowedError':
            case 'AbortError':
                return 'The passkey prompt was cancelled or timed out.';
            case 'SecurityError':
                return 'This site is not allowed to use passkeys here.';
            case 'NotSupportedError':
                return 'This browser does not support passkeys.';
        }
    }
    return 'Your passkey could not be used.';
}

/**
 * The passkey sign-in step, after a password step that answered `check-passkey`:
 * POST /v2/admin/login/passkey/options, the browser's passkey prompt, then
 * POST /v2/admin/login/passkey/verify. On success the API replaces the pre-login
 * cookie with the signed-in session cookie.
 *
 * @throws {LoginError} When the API refuses a step or the passkey prompt fails.
 */
export async function postPasskeyLogin(): Promise<PasskeyResponse> {
    const optionsRes = await fetch(api('/login/passkey/options'), {
        method: 'POST',
        cache: 'no-store',
    });
    if (!optionsRes.ok) {
        throw new LoginError(
            passkeyErrorMessage(optionsRes),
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
        throw new LoginError(webAuthnErrorMessage(error), 0);
    }

    const verifyRes = await fetch(api('/login/passkey/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
        cache: 'no-store',
    });
    if (!verifyRes.ok) {
        throw new LoginError(passkeyErrorMessage(verifyRes), verifyRes.status);
    }
    return (await verifyRes.json()) as PasskeyResponse;
}

export async function getSession() {}
