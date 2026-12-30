import type { LoginResponse } from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { LoginError } from './error';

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
    const res = await fetch(adminRoute('/login/password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        cache: 'no-store',
    });
    if (!res.ok) throw new LoginError(await loginErrorMessage(res), res.status);
    return (await res.json()) as LoginResponse;
}
