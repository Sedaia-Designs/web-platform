// region Imports
import { createRouter } from '~/lib/router.ts';
import { adminAuthRateLimit, requireSession } from '~/v2/admin/lib';
import { confirm } from './confirm';
import { elevate } from './elevate';
// endregion
// region Create Routers
/**
 * Re-verification routes for a signed-in user, under `/v2/admin/auth`.
 *
 * - `POST /check`: password confirmation before a minor destructive action
 * - `POST /elevate/options`, `POST /elevate/verify`: the sudo step-up with any
 *   of the account's passkeys
 */
export const auth = createRouter();

// Every route here needs a stage 2 session; per-IP limit before any
// body or database work
auth.use('*', requireSession(), adminAuthRateLimit);
// endregion
// region Routes
auth.route('/check', confirm);
auth.route('/elevate', elevate);
// endregion
