import { passkey } from './passkey.ts';
import { password } from './password.ts';
import { adminAuthRateLimit } from '~/v2/admin/lib';
import { createRouter } from '~/lib/router.ts';

const login = createRouter();

// AI-written: per-IP limit on every auth write, before any body or database work
login.use('*', adminAuthRateLimit);

login.get('/', (c) => c.text('Authentication Requested'));

// Each step is its own router, mounted under /v2/admin/login. `core.ts` adds the
// per-IP rate limit first, so it covers every route mounted here.
login.route('/password', password);
login.route('/passkey', passkey);

export { login };
