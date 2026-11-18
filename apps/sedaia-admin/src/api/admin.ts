// Typed handlers for the admin API served by the API (apps/api-worker) under `/v2/admin`. In development the
// admin app's Vite proxy forwards `/v2` to the local API; in production its vercel.json rewrites
// it to api.sedaia-designs.org, so requests stay same-origin and session cookies belong to the
// admin site.

import {
    createRoutes,
    fetchMessage,
    type ApiMessage,
    fetchJson,
} from '@sedaia/api';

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

export interface MfaResponse {
    authenticated: boolean;
}

export function postMfa(mfaToken: string): Promise<MfaResponse> {
    return fetchJson(api('/login/mfa-check'), 'MFA Failed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaToken }),
        cache: 'no-store',
    });
}
