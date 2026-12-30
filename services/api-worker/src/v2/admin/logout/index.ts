import { createRouter } from '~/lib/router.ts';
import {
    Audit,
    clearSessionCookie,
    requestMeta,
    requireSession,
    revokeSession,
    sessionPublicId,
    useAdminDatabase,
} from '~/v2/admin/lib';

/**
 * `POST /v2/admin/logout`: revokes the signed-in session and deletes its cookie.
 * Answers 204. Audited as `auth.logout`, under the session that ended.
 */
export const logout = createRouter();

logout.use('*', requireSession());

logout.post('/', async (c) => {
    const { session, hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const { ip, userAgent } = requestMeta(c);

    await revokeSession(db, hash);
    clearSessionCookie(c);
    await new Audit({
        db,
        userId: session.user_id,
        username: session.username,
        action: 'auth.logout',
        ip,
        userAgent,
        sessionId: await sessionPublicId(hash),
    }).success();

    return c.body(null, 204);
});
