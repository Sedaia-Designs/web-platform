import { createRouter } from '~/lib/router.ts';
import { adminAuthRateLimit } from '~/v2/admin/lib';

const session = createRouter();

// AI-written: per-IP limit on every auth write, before any body or database work
session.use('*', adminAuthRateLimit);
