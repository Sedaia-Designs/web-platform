// HANDWRITTEN API ONLY, NO LLM ASSISTANCE
// Ported from the handwritten Kotlin `v2/admin/AdminRoutes.kt` and `Extensions.kt` during the
// Workers migration, with the user's permission. Keep further `/v2` changes handwritten.
// Exception: `adminOrigins` and `adminCsrf` are AI-written, at the user's request.
import { allowOrigins, requireOrigins } from '~/lib/cors';
import { createRouter } from '~/lib/router';
import { submit } from './auth.ts';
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

admin.route('/auth', submit);
