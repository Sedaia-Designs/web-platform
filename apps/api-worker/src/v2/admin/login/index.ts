import { email } from './email.ts';
import { invite } from './invite.ts';
import { passkey } from './passkey.ts';
import { password } from './password.ts';
import { adminAuthRateLimit } from '~/v2/admin/lib';
import { createRouter } from '~/lib/router.ts';
import { enroll } from '~/v2/admin/login/enroll.ts';

/**
 * The sign-in steps, under `/v2/admin/login`. See `Stage` in lib/sql.ts for how they
 * move a session from stage 0 to stage 2.
 *
 * - `/password`: the password step, and the temporary password reset
 * - `/passkey`: the passkey step
 * - `/enroll`: first passkey registration
 * - `/invite`: accepting an emailed invite
 * - `/email`: confirming a new email address from its emailed link
 */
const login = createRouter();

// Per-IP limit on every auth write, before any body or database work
login.use('*', adminAuthRateLimit);

// Each step is its own router, mounted under /v2/admin/login. The rate limit above
// is registered first, so it covers every route mounted here.
login.route('/password', password);
login.route('/passkey', passkey);
login.route('/enroll', enroll);
login.route('/invite', invite);
login.route('/email', email);

export { login };
