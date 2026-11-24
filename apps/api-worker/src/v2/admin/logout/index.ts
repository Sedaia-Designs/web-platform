import { createRouter } from '~/lib/router.ts';
import {
    clearSessionCookie,
    requireSession,
    revokeSession,
    useAdminDatabase,
} from '~/v2/admin/lib';

/**
 * `POST /v2/admin/logout`: revokes the signed-in session and deletes its cookie.
 * Answers 204.
 */
export const logout = createRouter();

logout.use('*', requireSession());

logout.post('/', async (c) => {
    const { hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);

    await revokeSession(db, hash);
    clearSessionCookie(c);

    return c.body(null, 204);
});
