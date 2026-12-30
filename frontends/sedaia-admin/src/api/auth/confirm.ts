import { adminRoute } from '../routes';
import { StepUpError } from './error';

/** The API's generic answer to any failed attempt; see `InvalidAttempt`. */
const GENERIC_ERROR = 'Invalid attempt';

/** Turns a failed /auth/check response into a message for the user. */
async function confirmErrorMessage(res: Response): Promise<string> {
    switch (res.status) {
        case 401: {
            // Only the expired-password reply carries its own message. The generic one is
            // most often a wrong password, which counts toward the account lockout.
            const body = (await res.json().catch(() => null)) as {
                error?: unknown;
            } | null;
            return typeof body?.error === 'string' &&
                body.error !== GENERIC_ERROR
                ? body.error
                : 'That password was not accepted.';
        }
        case 413:
            return 'That password is too long.';
        case 429:
            return 'Too many attempts. Wait a minute, then try again.';
        default:
            return `Could not confirm the password: ${res.status}`;
    }
}

/**
 * POST /v2/admin/auth/check — re-enters the password before a minor destructive action. On
 * success the session holds a single-use confirmation, which the next action guarded by
 * `requireDangerConfirmed` uses up, whether that action succeeds or not.
 *
 * Not wrapped in `guardSession`: a 401 here is a failed attempt, not necessarily an ended session.
 *
 * @throws {StepUpError} When the API refuses the password or the request.
 */
export async function postConfirmPassword(password: string): Promise<void> {
    const res = await fetch(adminRoute('/auth/check'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
        cache: 'no-store',
    });
    if (!res.ok) {
        throw new StepUpError(await confirmErrorMessage(res), res.status);
    }
}
