import { query } from '@solidjs/router';
import { ApiError, errorMessage, fetchJson, request } from '@sedaia/api';
import type {
    AdminInviteResponse,
    AdminUser,
} from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { guardSession } from '../session';

// Calls to /v2/admin/users, for sudoers and root. Every write needs a passkey step-up, so wrap
// it in `withElevation`; failures stay `ApiError`s for that wrapper to read. Show them with
// `usersErrorMessage`.

/** `/v2/admin/users` followed by `rest`. */
function usersRoute(rest = ''): string {
    return adminRoute(`/users${rest}`);
}

/** `/v2/admin/users/{id}` followed by `rest`. */
function userRoute(id: string, rest: string): string {
    return usersRoute(`/${encodeURIComponent(id)}${rest}`);
}

/** Sends a bodiless write whose answer has no body to read. */
async function send(
    url: string,
    method: string,
    failure: string,
): Promise<void> {
    await guardSession(request(url, failure, { method, cache: 'no-store' }));
}

/** What `POST /v2/admin/users` takes. */
export interface UserInvite {
    username: string;
    displayName: string;
    email: string;
    role: 'user' | 'sudoer';
}

/** GET /v2/admin/users — every account, by username. Cached until revalidated. */
export const listUsers = query(
    (): Promise<AdminUser[]> =>
        guardSession(
            fetchJson<AdminUser[]>(usersRoute(), 'Could not load the users', {
                cache: 'no-store',
            }),
        ),
    'listUsers',
);

/**
 * POST /v2/admin/users — creates an account and emails its invite. `emailSent` is `false` when
 * the account was saved but the email wasn't sent.
 *
 * @throws {ApiError} 400 for a bad field, 403 `Elevation required` without a step-up, or 409 for
 *     a taken username or email.
 */
export function inviteUser(invite: UserInvite): Promise<AdminInviteResponse> {
    return guardSession(
        fetchJson<AdminInviteResponse>(
            usersRoute(),
            'Could not invite the user',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(invite),
                cache: 'no-store',
            },
        ),
    );
}

/**
 * POST /v2/admin/users/{id}/invite — replaces the invite and emails it.
 *
 * @throws {ApiError} 403 `Elevation required`, 404 for an unknown user, or 409 when the account
 *     is set up, disabled or has no email.
 */
export function resendInvite(id: string): Promise<AdminInviteResponse> {
    return guardSession(
        fetchJson<AdminInviteResponse>(
            userRoute(id, '/invite'),
            'Could not resend the invite',
            { method: 'POST', cache: 'no-store' },
        ),
    );
}

/**
 * DELETE /v2/admin/users/{id}/invite — revokes the open invite.
 *
 * @throws {ApiError} 403 `Elevation required`, 404 with no open invite, or 409 once the account
 *     is set up.
 */
export function revokeInvite(id: string): Promise<void> {
    return send(
        userRoute(id, '/invite'),
        'DELETE',
        'Could not revoke the invite',
    );
}

/**
 * POST /v2/admin/users/{id}/disable — disables the account, signing it out and revoking its
 * invite.
 *
 * @throws {ApiError} 403 `Elevation required`, or `Forbidden` for root and your own account.
 */
export function disableUser(id: string): Promise<void> {
    return send(
        userRoute(id, '/disable'),
        'POST',
        'Could not disable the account',
    );
}

/**
 * POST /v2/admin/users/{id}/enable — enables a disabled account.
 *
 * @throws {ApiError} 403 `Elevation required`, or `Forbidden` for root and your own account.
 */
export function enableUser(id: string): Promise<void> {
    return send(
        userRoute(id, '/enable'),
        'POST',
        'Could not enable the account',
    );
}

/**
 * The message to show for a failed users call: the API's own `{ error }` when it sent one, except
 * a bare 403 or a 429, which get a plainer one.
 */
export function usersErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
        if (error.status === 429) {
            return 'Too many attempts. Wait a minute, then try again.';
        }
        const body = error.body as { error?: unknown } | undefined;
        if (body?.error === 'Forbidden') {
            return "You aren't allowed to do that.";
        }
        if (typeof body?.error === 'string') {
            return body.error.endsWith('.') ? body.error : `${body.error}.`;
        }
    }
    return errorMessage(error);
}
