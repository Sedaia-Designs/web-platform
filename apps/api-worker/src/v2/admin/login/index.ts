import { passkey } from './passkey.ts';
import { password } from './password.ts';
import { adminAuthRateLimit } from '~/v2/admin/lib';
import { createRouter } from '~/lib/router.ts';
import { enroll } from '~/v2/admin/login/enroll.ts';

const login = createRouter();

// AI-written: per-IP limit on every auth write, before any body or database work
login.use('*', adminAuthRateLimit);

// Each step is its own router, mounted under /v2/admin/login. The rate limit above
// is registered first, so it covers every route mounted here.
login.route('/password', password);
login.route('/passkey', passkey);
login.route('/enroll', enroll);

export { login };
