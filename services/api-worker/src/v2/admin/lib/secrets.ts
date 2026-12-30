import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';

/**
 * Returns the secret used to sign admin cookies.
 *
 * Locally, `wrangler dev` reads `COOKIE_SECRET` from `services/api-worker/.env`; in
 * production it is a Worker secret set with `wrangler secret put COOKIE_SECRET`.
 * Throws if it is missing, so cookies are never signed with an empty key.
 *
 * @param c The request context holding the Worker's environment bindings.
 * @return The cookie signing secret.
 */
export function getCookieSecret(c: Context<AppEnv>): string {
    const secret = c.env.COOKIE_SECRET;
    if (!secret) {
        throw new Error('COOKIE_SECRET is not set');
    }
    return secret;
}
