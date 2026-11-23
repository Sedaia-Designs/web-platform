import { createRouter } from '~/lib/router.ts';
import { adminAuthRateLimit, requireSession } from '~/v2/admin/lib';

export const session = createRouter();

// AI-written: per-IP limit on every auth write, before any body or database work
session.use('*', requireSession(), adminAuthRateLimit);

session.get('/', async (c) => {

});
