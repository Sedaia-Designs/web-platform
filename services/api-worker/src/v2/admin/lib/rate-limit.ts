// Per-IP rate limit for the admin auth routes.
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '~/env';
import { requestMeta } from './client';

/** Matches the `period` of `ADMIN_AUTH_RATE_LIMIT` in wrangler.jsonc. */
const RATE_LIMIT_PERIOD_SECONDS = 60;

/**
 * Answers 429 once an IP has made more writes to the auth routes than
 * `ADMIN_AUTH_RATE_LIMIT` allows. GET, HEAD and OPTIONS pass through uncounted.
 *
 * It runs before the body is read or the database is opened, so a flood costs
 * neither. Rejected requests aren't audit-logged for the same reason.
 */
export const adminAuthRateLimit = createMiddleware<AppEnv>(async (c, next) => {
    if (/^(GET|HEAD|OPTIONS)$/.test(c.req.method)) return next();

    // `wrangler dev` may send no client IP; those requests share one bucket.
    const { ip } = requestMeta(c);
    const { success } = await c.env.ADMIN_AUTH_RATE_LIMIT.limit({
        key: `admin-auth:${ip ?? 'unknown'}`,
    });
    if (!success) {
        c.header('Retry-After', String(RATE_LIMIT_PERIOD_SECONDS));
        return c.json<ErrorResponse>(
            { error: 'Too many attempts, try again later' },
            429,
        );
    }
    return next();
});
