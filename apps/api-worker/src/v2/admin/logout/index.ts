import { createRouter } from '~/lib/router.ts';
import {
    requireSession,
    revokeSession,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { deleteCookie } from 'hono/cookie';

export const logout = createRouter();

logout.use('*', requireSession());

logout.post('/', async (c) => {
    const { hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);

    await revokeSession(db, hash);
    deleteCookie(c, 'adminSession');

    return c.status(204);
    return c.status(204);
});
