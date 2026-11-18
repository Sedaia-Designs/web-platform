import { createRouter } from '~/lib/router.ts';
import { adminAuthRateLimit } from '~/v2/admin/lib';

export const login = createRouter();

// AI-written: per-IP limit on every auth write, before any body or database work
login.use('*', adminAuthRateLimit);

login.get('/', (c) => c.text('Authentication Requested'));
