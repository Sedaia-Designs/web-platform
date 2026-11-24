import { query } from '@solidjs/router';
import { redirect } from '@solidjs/web';
import { ApiError, fetchJson } from '@sedaia/api';
import type {
    KeepaliveResponse,
    SessionResponse,
} from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { paths } from '~/router';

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
            if (error instanceof ApiError && error.status === 401) {
                throw redirect(String(paths.login({ redirect: from })));
            }
            throw error;
        }
    },
    'requireUser',
);
