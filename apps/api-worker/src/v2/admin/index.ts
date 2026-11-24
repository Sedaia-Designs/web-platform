// HANDWRITTEN API ONLY, NO LLM ASSISTANCE
// Ported from the handwritten Kotlin `v2/admin/AdminRoutes.kt` and `Extensions.kt` during the
// Workers migration, with the user's permission. Keep further `/v2` changes handwritten.
// Exception: `adminOrigins` and `adminCsrf` are AI-written, at the user's request.
// region Imports
import { allowOrigins, requireOrigins } from '~/lib/cors';
import { createRouter } from '~/lib/router';
import { login } from './login';
import { logout } from './logout';
import { closeAdminDatabase } from '~/v2/admin/lib';
import { session } from '~/v2/admin/session';
import { auth } from '~/v2/admin/auth';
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
    allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
});

/** Rejects cross-site form posts to any admin route; see `requireOrigins`. */
export const adminCsrf = requireOrigins(adminOrigins);
// endregion

// region Router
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

admin.route('/login', login);
admin.route('/session', session);
admin.route('/logout', logout);
admin.route('/auth', auth);
// endregion

// region Planned Routes
/*
 * AI-written, at the user's request: the routes still to build, from
 * docs/plans/admin-auth-plan.md (section 6, "Routes and middleware").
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
// endregion
