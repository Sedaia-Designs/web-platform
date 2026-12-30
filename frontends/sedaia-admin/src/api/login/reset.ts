import type { PasswordResetResponse } from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { LoginError } from './error';

/** The API's generic answer to any failed sign-in; see `InvalidAttempt`. */
const GENERIC_LOGIN_ERROR = 'Invalid attempt';

/** The `error` field of a failed response, when it has one. */
async function errorField(res: Response): Promise<string | undefined> {
    const body = (await res.json().catch(() => null)) as {
        error?: unknown;
    } | null;
    return typeof body?.error === 'string' ? body.error : undefined;
}

/** Turns a failed password-reset response into a message for the user. */
async function resetErrorMessage(res: Response): Promise<string> {
    switch (res.status) {
        case 400:
            // A new password the API refused, with the reason: its length, or the
            // temporary password reused
            return (await errorField(res)) ?? 'That password cannot be used.';
        case 401: {
            // Only the expired-temporary-password reply carries its own message; the
            // generic one most often means the five-minute pre-login session ran out
            const error = await errorField(res);
            return error !== undefined && error !== GENERIC_LOGIN_ERROR
                ? error
                : 'Password reset failed. Start over and sign in again.';
        }
        case 413:
            return 'That request was too large.';
        case 429:
            return 'Too many sign-in attempts. Wait a minute, then try again.';
        default:
            return `Could not change the password: ${res.status}`;
    }
}

/**
 * POST /v2/admin/login/password/reset — replaces a temporary password, after a password step
 * that answered `password-reset`. On success the API moves the pre-login session to a new
 * cookie, signs out the user's other sessions and says which step comes next.
 *
 * @throws {LoginError} When the API refuses the new password or the session.
 */
export async function postPasswordReset(
    newPassword: string,
): Promise<PasswordResetResponse> {
    const res = await fetch(adminRoute('/login/password/reset'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
        cache: 'no-store',
    });
    if (!res.ok) throw new LoginError(await resetErrorMessage(res), res.status);
    return (await res.json()) as PasswordResetResponse;
}
