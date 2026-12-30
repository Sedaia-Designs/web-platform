import type { InviteAcceptResponse } from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { LoginError } from './error';

/** Turns a failed invite response into a message for the user. */
function inviteErrorMessage(res: Response): string {
    switch (res.status) {
        case 401:
            // The API answers every refused invite the same way
            return 'This invite link is invalid or has expired. Ask the person who invited you to send a new one.';
        case 413:
            return 'That request was too large.';
        case 429:
            return 'Too many sign-in attempts. Wait a minute, then try again.';
        default:
            return `Could not set up your account: ${res.status}`;
    }
}

/**
 * POST /v2/admin/login/invite — accepts an emailed invite, using it up. On success the API
 * sets a five-minute pre-login session cookie and answers the account's username; the
 * password reset step comes next.
 *
 * @param token The token from the invite link's fragment.
 * @throws {LoginError} When the API refuses the invite.
 */
export async function postInviteAccept(
    token: string,
): Promise<InviteAcceptResponse> {
    const res = await fetch(adminRoute('/login/invite'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        cache: 'no-store',
    });
    if (!res.ok) throw new LoginError(inviteErrorMessage(res), res.status);
    return (await res.json()) as InviteAcceptResponse;
}
