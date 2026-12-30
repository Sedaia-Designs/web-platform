import { request } from '@sedaia/api';
import { adminRoute } from './routes';

/**
 * POST /v2/admin/logout — revokes the signed-in session and deletes its cookie.
 *
 * @throws {ApiError} With status 401 when the session had already ended.
 */
export async function postLogout(): Promise<void> {
    await request(adminRoute('/logout'), 'Could not sign out', {
        method: 'POST',
        cache: 'no-store',
    });
}
