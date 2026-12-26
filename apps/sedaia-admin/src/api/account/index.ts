import { query } from '@solidjs/router';
import { ApiError, errorMessage, fetchJson, request } from '@sedaia/api';
import {
    startRegistration,
    type PublicKeyCredentialCreationOptionsJSON,
    type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import type {
    AccountPasskey,
    AccountResponse,
    AccountSession,
    EmailChangeResponse,
    RevokeSessionsResponse,
} from '@sedaia/types/api/v2/responses';
import { webAuthnErrorMessage } from '../login/webauthn';
import { adminRoute } from '../routes';
import { guardSession } from '../session';

// Calls to /v2/admin/account: the signed-in user's profile, password, passkeys and sessions.
// Failures stay `ApiError`s, so a step-up wrapper can read a 403 `Confirmation required`; show
// them with `accountErrorMessage`.

/** `/v2/admin/account` followed by `rest`. */
function accountRoute(rest = ''): string {
    return adminRoute(`/account${rest}`);
}

/** Sends `body` (none, when `undefined`) as JSON and answers the raw response. */
function send(
    url: string,
    method: string,
    body: unknown,
    failure: string,
): Promise<Response> {
    return guardSession(
        request(url, failure, {
            method,
            cache: 'no-store',
            ...(body === undefined
                ? {}
                : {
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(body),
                  }),
        }),
    );
}

/** Like {@link send}, and answers the response's JSON body. */
async function sendJson<T>(
    url: string,
    method: string,
    body: unknown,
    failure: string,
): Promise<T> {
    const res = await send(url, method, body, failure);
    return (await res.json()) as T;
}

/** Fetches a JSON body after sign-in. */
function load<T>(url: string, failure: string): Promise<T> {
    return guardSession(fetchJson<T>(url, failure, { cache: 'no-store' }));
}

/**
 * The message to show for a failed account call: the API's own `{ error }` when it sent one,
 * except a bare 401 or 413, which get a plainer one.
 */
export function accountErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
        if (error.status === 413) return 'That request was too large.';
        if (error.status === 429) {
            return 'Too many attempts. Wait a minute, then try again.';
        }
        const body = error.body as { error?: unknown } | undefined;
        if (
            typeof body?.error === 'string' &&
            body.error !== 'Invalid attempt'
        ) {
            return body.error.endsWith('.') ? body.error : `${body.error}.`;
        }
        if (error.status === 401) {
            return 'That was refused. Try again, or sign in again.';
        }
    }
    return errorMessage(error);
}

// region Profile
/** GET /v2/admin/account — the signed-in user's profile. Cached until revalidated. */
export const getAccount = query(
    (): Promise<AccountResponse> =>
        load<AccountResponse>(accountRoute(), 'Could not load your account'),
    'getAccount',
);

/**
 * PATCH /v2/admin/account — sets the display name. Answers the updated profile.
 *
 * @throws {ApiError} 400 for a blank or too-long name.
 */
export function updateDisplayName(
    displayName: string,
): Promise<AccountResponse> {
    return sendJson<AccountResponse>(
        accountRoute(),
        'PATCH',
        { displayName },
        'Could not save your name',
    );
}

/**
 * POST /v2/admin/account/email — asks to move security notices to a new address. Needs a
 * password confirmation: wrap it in `withConfirmation`. The API emails the new address a link to
 * `/confirm-email` and tells the current one; the account keeps its address until the link is
 * opened. Answers the profile with the address pending, and whether the link was sent.
 *
 * @throws {ApiError} 403 `Confirmation required`, 400 for an invalid or unchanged address, or
 *     409 for one another account has.
 */
export function changeEmail(email: string): Promise<EmailChangeResponse> {
    return sendJson<EmailChangeResponse>(
        accountRoute('/email'),
        'POST',
        { email },
        'Could not change your email address',
    );
}

/**
 * DELETE /v2/admin/account/email — drops the address waiting to be confirmed. Answers the
 * profile.
 *
 * @throws {ApiError} 404 when nothing is pending.
 */
export function cancelEmailChange(): Promise<AccountResponse> {
    return sendJson<AccountResponse>(
        accountRoute('/email'),
        'DELETE',
        undefined,
        'Could not cancel the email change',
    );
}

/**
 * POST /v2/admin/account/password — replaces the password. The API signs out every other session
 * and gives this one a new cookie.
 *
 * @throws {ApiError} 400 for a wrong current password or an unacceptable new one, 403 while the
 *     account is locked.
 */
export async function changePassword(
    currentPassword: string,
    newPassword: string,
): Promise<void> {
    await send(
        accountRoute('/password'),
        'POST',
        { currentPassword, newPassword },
        'Could not change your password',
    );
}
// endregion

// region Passkeys
/** GET /v2/admin/account/passkeys — the user's passkeys, oldest first. Cached until revalidated. */
export const listAccountPasskeys = query(
    (): Promise<AccountPasskey[]> =>
        load<AccountPasskey[]>(
            accountRoute('/passkeys'),
            'Could not load your passkeys',
        ),
    'listAccountPasskeys',
);

/**
 * POST /v2/admin/account/passkeys/options — starts a registration. Needs the security key
 * step-up, or a password confirmation for an account without a security key: wrap it in
 * `withStepUp`.
 *
 * @throws {ApiError} 403 `Elevation required` or `Confirmation required`, or 409 once the
 *     account has the most passkeys allowed.
 */
export function postPasskeyOptions(): Promise<PublicKeyCredentialCreationOptionsJSON> {
    return sendJson<PublicKeyCredentialCreationOptionsJSON>(
        accountRoute('/passkeys/options'),
        'POST',
        undefined,
        'Could not start adding a passkey',
    );
}

/**
 * Shows the browser's passkey creation prompt for `optionsJSON`, from {@link postPasskeyOptions},
 * then POST /v2/admin/account/passkeys/verify. Answers the saved passkey.
 *
 * @throws {Error} With a message for the user when the prompt fails or is cancelled.
 * @throws {ApiError} When the API refuses the passkey, such as 409 for one already registered.
 */
export async function registerPasskey(
    optionsJSON: PublicKeyCredentialCreationOptionsJSON,
    nickname: string | null,
): Promise<AccountPasskey> {
    let credential: RegistrationResponseJSON;
    try {
        credential = await startRegistration({ optionsJSON });
    } catch (error) {
        throw new Error(
            webAuthnErrorMessage(error, 'Your passkey could not be created.'),
            { cause: error },
        );
    }
    return sendJson<AccountPasskey>(
        accountRoute('/passkeys/verify'),
        'POST',
        { credential, nickname },
        'Could not save the passkey',
    );
}

/** PATCH /v2/admin/account/passkeys/{id} — renames a passkey; `null` clears its name. */
export function renamePasskey(
    id: string,
    nickname: string | null,
): Promise<AccountPasskey> {
    return sendJson<AccountPasskey>(
        accountRoute(`/passkeys/${encodeURIComponent(id)}`),
        'PATCH',
        { nickname },
        'Could not rename the passkey',
    );
}

/**
 * DELETE /v2/admin/account/passkeys/{id} — removes a passkey. Needs the same step-up as
 * {@link postPasskeyOptions}: wrap it in `withStepUp`.
 *
 * @throws {ApiError} 403 `Elevation required` or `Confirmation required`, or 409 for the last
 *     passkey, or a sudoer's last security key.
 */
export async function removePasskey(id: string): Promise<void> {
    await send(
        accountRoute(`/passkeys/${encodeURIComponent(id)}`),
        'DELETE',
        undefined,
        'Could not remove the passkey',
    );
}
// endregion

// region Sessions
/** GET /v2/admin/account/sessions — the user's live sessions. Cached until revalidated. */
export const listAccountSessions = query(
    (): Promise<AccountSession[]> =>
        load<AccountSession[]>(
            accountRoute('/sessions'),
            'Could not load your sessions',
        ),
    'listAccountSessions',
);

/** DELETE /v2/admin/account/sessions/{id} — signs out one of the user's other sessions. */
export async function revokeAccountSession(id: string): Promise<void> {
    await send(
        accountRoute(`/sessions/${encodeURIComponent(id)}`),
        'DELETE',
        undefined,
        'Could not sign out that session',
    );
}

/** POST /v2/admin/account/sessions/revoke-others — signs out every other session. */
export function revokeOtherSessions(): Promise<RevokeSessionsResponse> {
    return sendJson<RevokeSessionsResponse>(
        accountRoute('/sessions/revoke-others'),
        'POST',
        undefined,
        'Could not sign out your other sessions',
    );
}
// endregion
