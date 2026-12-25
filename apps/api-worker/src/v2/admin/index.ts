// region Imports
import { allowOrigins, requireOrigins } from '~/lib/cors';
import { createRouter } from '~/lib/router';
import { login } from './login';
import { logout } from './logout';
import { closeAdminDatabase } from '~/v2/admin/lib';
import { session } from '~/v2/admin/session';
import { auth } from '~/v2/admin/auth';
import { account } from '~/v2/admin/account';
import { storage } from '~/v2/admin/storage';
import { renders } from '~/v2/admin/renders';
import { releases } from '~/v2/admin/releases';
import { users } from '~/v2/admin/users';
import { audit } from '~/v2/admin/audit';
// endregion

// region Origins, CORS and CSRF
/** The admin app's production host and its local dev server on port 3004. */
const adminOrigins = {
    hosts: ['admin.sedaia-designs.org'],
    localPorts: [3004],
};

/**
 * Credentialed CORS for the admin app only (`configureAdminOrigin()` in Kotlin): its
 * production host and its local dev server on port 3004.
 */
export const adminCors = allowOrigins({
    ...adminOrigins,
    credentials: true,
    allowHeaders: ['Content-Type'],
    allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
});

/** Rejects cross-site form posts to any admin route; see `requireOrigins`. */
export const adminCsrf = requireOrigins(adminOrigins);
// endregion

// region Router
/**
 * The admin routes under `/v2/admin`, behind credentialed CORS and the CSRF origin
 * check. Each request's database client is closed by `closeAdminDatabase` after the
 * response.
 *
 * - `/login`: the sign-in steps (password, password reset, passkey, passkey enrollment)
 * - `/session`: the signed-in session's details and keepalive
 * - `/logout`: ends the session
 * - `/auth`: password confirmation and the sudo step-up
 * - `/account`: the signed-in user's profile, password, passkeys and sessions
 * - `/storage`: R2 file management and per-folder access grants
 * - `/renders`: the render catalog
 * - `/releases`: downloadable projects, their releases and labels
 * - `/users`: invite, list, disable and enable accounts, for sudoers
 * - `/audit`: reading the audit log
 */
export const admin = createRouter();

admin.use('*', adminCors);
admin.use('*', adminCsrf);
admin.use('*', closeAdminDatabase);

admin.route('/login', login);
admin.route('/session', session);
admin.route('/logout', logout);
admin.route('/auth', auth);
admin.route('/account', account);
admin.route('/storage', storage);
admin.route('/renders', renders);
admin.route('/releases', releases);
admin.route('/users', users);
admin.route('/audit', audit);
// endregion

// region Planned Routes
/*
 * The routes still to build, from
 * .scratchbook/archive/docs/plans/admin-auth-plan.md (section 6, "Routes and middleware").
 *
 * Hardening:
 *   TODO: audit entry for logout
 *   TODO: scheduled deleteStaleSessions (a `scheduled` handler and triggers.crons)
 */
// endregion
