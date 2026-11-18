// HANDWRITTEN API ONLY, NO LLM ASSISTANCE
// Ported from the handwritten Kotlin `v2/admin/AdminRoutes.kt` and `Extensions.kt` during the
// Workers migration, with the user's permission. Keep further `/v2` changes handwritten.
// Exception: `adminOrigins` and `adminCsrf` are AI-written, at the user's request.
import { allowOrigins, requireOrigins } from '~/lib/cors';
import { createRouter } from '~/lib/router';
import { login } from './login';
import { closeAdminDatabase } from '~/v2/admin/lib';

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
    allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
});

/** Rejects cross-site form posts to any admin route; see `requireOrigins`. */
export const adminCsrf = requireOrigins(adminOrigins);

/**
 * The admin routes under `/v2/admin`.
 *
 * Currently placeholders that answer with plain-text messages, as Ktor's `respond(String)`
 * did. For future development, these must pass through two authentication layers: a
 * password, then a passkey.
 */
export const admin = createRouter();

admin.use('*', adminCors);
admin.use('*', adminCsrf);
admin.use('*', closeAdminDatabase);

admin.get('/', (c) => c.text('Not Implemented'));
admin.get('/session', (c) => c.text('Session Validated'));

admin.route('/login', login);

/*
 * AI-written, at the user's request: the routes still to build, from
 * docs/plans/admin-auth-plan.html (section 6, "Routes and middleware").
 *
 * Middleware (lib/middleware.ts), one check each, applied per sub-router:
 *   TODO: requireStage(stage)  - a live session in `stage`; used for stage 1
 *                                 ('password_verified'). See `Stage` in lib/sql.ts
 *   TODO: requireSession()     - a stage 2 session; revoke on idle, expiry,
 *                                 revocation or a disabled user (getSession)
 *   TODO: requireRole(level)   - root / sudoer / user
 *   TODO: requireElevated()    - a passkey step-up within the last 5 minutes
 *
 * Account setup (login/), behind requireStage('password_verified'):
 *   TODO: POST /login/password/reset  {newPassword} - only while password_reset_required;
 *         replaceTemporaryPassword, then {next: 'enroll-passkey' | 'check-passkey'}
 *   TODO: POST /login/enroll/options  - only once the reset is done and the user has no passkeys
 *   TODO: POST /login/enroll/verify   {credential} - insertPasskey, then sign in as
 *         /login/passkey/verify does
 *
 * Session (session/, logout/), behind requireSession():
 *   TODO: GET  /session            - replace the placeholder above;
 *         {user, role, idleExpiresAt, absoluteExpiresAt, elevatedUntil}
 *   TODO: POST /session/keepalive  - touchSession, return the new idleExpiresAt
 *   TODO: POST /logout             - revokeSession, delete the cookie, 204
 *
 * Elevation (auth/), behind requireSession():
 *   TODO: POST /auth/elevate/options  - step-up challenge, device-bound passkeys only
 *   TODO: POST /auth/elevate/verify   - elevateSession (elevated_until = now + 5 min)
 *
 * App routes:
 *   TODO: GET / - replace the placeholder above
 *   TODO: user management for sudoers (createUser, revokeOtherSessions), behind
 *         requireRole('sudoer') and requireElevated()
 *
 * Hardening:
 *   TODO: audit entries for reset, enroll, logout and elevate
 *   TODO: scheduled deleteStaleSessions (a `scheduled` handler and triggers.crons)
 */
