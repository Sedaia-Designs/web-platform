import { adminRoute } from '../routes';
import { LoginError } from './error';

/** Turns a refused confirmation into a message for the user. */
function confirmErrorMessage(res: Response, body: unknown): string {
    switch (res.status) {
        case 401:
            // The API answers every refused link the same way
            return 'This link is invalid or has expired. Enter the address again on your account page to get a new one.';
        case 409: {
            const error = (body as { error?: unknown } | null)?.error;
            return typeof error === 'string'
                ? error
                : 'Another account has this address now.';
        }
        case 413:
            return 'That request was too large.';
        case 429:
            return 'Too many attempts. Wait a minute, then try again.';
        default:
            return `Could not confirm your email address: ${res.status}`;
    }
}

/**
 * POST /v2/admin/login/email — confirms a new email address with the token from its emailed
 * link, which switches the account to it. Needs no session. Answers 204.
 *
 * @param token The token from the link's fragment.
 * @throws {LoginError} When the API refuses the link.
 */
export async function postEmailConfirm(token: string): Promise<void> {
    const res = await fetch(adminRoute('/login/email'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        cache: 'no-store',
    });
    if (!res.ok) {
        const body: unknown = await res.json().catch(() => null);
        throw new LoginError(confirmErrorMessage(res, body), res.status);
    }
}
