// Typed handlers for the admin API served by the API (apps/api-worker) under `/v2/admin`. In development the
// admin app's Vite proxy forwards `/v2` to the local API; in production its vercel.json rewrites
// it to api.sedaia-designs.org, so requests stay same-origin and session cookies belong to the
// admin site.

import { createRoutes, fetchMessage, type ApiMessage } from '@sedaia/api';
import {
    startAuthentication,
    type AuthenticationResponseJSON,
    type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';

const api = createRoutes('/v2/admin');

export type AdminResponse = ApiMessage;

/** GET /v2/admin/login — the placeholder admin route used to test the plumbing. */
export function fetchAdminStatus(): Promise<AdminResponse> {
    // Admin data must never come from a cache
    return fetchMessage(api('/login'), 'Could not reach the admin API', {
        cache: 'no-store',
    });
}

/**
 * What the account must do after a correct password: change its temporary
 * password, register a first passkey, or sign in with an existing one.
 */
export type LoginNext = 'password-reset' | 'enroll-passkey' | 'check-passkey';

export interface LoginResponse {
    next: LoginNext;
}

/** A failed password step, with a message fit to show on the login form. */
export class LoginError extends Error {
    readonly status: number;

    constructor(message: string, status: number) {
        super(message);
        this.name = 'LoginError';
        this.status = status;
    }
}

/** The API's generic answer to any failed sign-in; see `InvalidAttempt`. */
const GENERIC_LOGIN_ERROR = 'Invalid attempt';

/** Turns a failed password-step response into a message for the user. */
async function loginErrorMessage(res: Response): Promise<string> {
    switch (res.status) {
        case 401: {
            // Only the expired-temporary-password reply carries its own message
            const body = (await res.json().catch(() => null)) as {
                error?: unknown;
            } | null;
            return typeof body?.error === 'string' &&
                body.error !== GENERIC_LOGIN_ERROR
                ? body.error
                : 'Incorrect username or password.';
        }
        case 413:
            return 'That request was too large.';
        case 429:
            return 'Too many sign-in attempts. Wait a minute, then try again.';
        default:
            return `Could not sign in: ${res.status}`;
    }
}

/**
 * POST /v2/admin/login/password — the first sign-in step. On success the API sets a
 * five-minute pre-login session cookie and says which step comes next.
 *
 * @throws {LoginError} When the API refuses the attempt.
 */
export async function postLogin(
    username: string,
    password: string,
): Promise<LoginResponse> {
    const res = await fetch(api('/login/password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        cache: 'no-store',
    });
    if (!res.ok) throw new LoginError(await loginErrorMessage(res), res.status);
    return (await res.json()) as LoginResponse;
}

/** An admin account's level; see the API's `Role`. */
export type Role = 'root' | 'sudoer' | 'user';

/** Body of a successful `POST /v2/admin/login/passkey/verify`: the signed-in session. */
export interface PasskeyResponse {
    username: string;
    displayName: string;
    role: Role;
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
