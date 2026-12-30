import { query, revalidate } from '@solidjs/router';
import { redirect } from '@solidjs/web';
import { ApiError, fetchJson } from '@sedaia/api';
import type {
    KeepaliveResponse,
    SessionResponse,
} from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { paths } from '~/router';

/** Whether a request failed because there is no signed-in session (an `ApiError` with status 401). */
export function isUnauthorized(error: unknown): boolean {
    return error instanceof ApiError && error.status === 401;
}

/**
 * GET /v2/admin/session — the signed-in user and the session's expiry times. Doesn't count as
 * activity, so it never extends the idle timer.
 *
 * @throws {ApiError} With status 401 when there is no signed-in session.
 */
export function getSession(): Promise<SessionResponse> {
    return fetchJson<SessionResponse>(
        adminRoute('/session'),
        'Could not check the admin session',
        { cache: 'no-store' },
    );
}

/**
 * POST /v2/admin/session/keepalive — resets the idle timer and answers the new idle expiry.
 *
 * @throws {ApiError} With status 401 when the session has already ended.
 */
export function postKeepalive(): Promise<KeepaliveResponse> {
    return fetchJson<KeepaliveResponse>(
        adminRoute('/session/keepalive'),
        'Could not keep the admin session alive',
        { method: 'POST', cache: 'no-store' },
    );
}

/**
 * The signed-in session for a protected route. Without one, redirects to the login page, which
 * returns to `from` after signing in.
 */
export const requireUser = query(
    async (from: string): Promise<SessionResponse> => {
        try {
            return await getSession();
        } catch (error) {
            if (isUnauthorized(error)) {
                throw redirect(String(paths.login({ redirect: from })));
            }
            throw error;
        }
    },
    'requireUser',
);

/**
 * Wraps a `/v2/admin` call made after sign-in. A 401 means the session has ended on the server,
 * whatever the client's timers say, so it revalidates `requireUser`, whose refetch redirects to
 * the login page. The call's result or error passes through unchanged.
 */
export async function guardSession<T>(call: Promise<T>): Promise<T> {
    try {
        return await call;
    } catch (error) {
        if (isUnauthorized(error)) revalidate(requireUser.key);
        throw error;
    }
}
