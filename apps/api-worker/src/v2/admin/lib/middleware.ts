import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '~/env';
import { waitUntil } from '~/lib/database';

/** Ends the request's database client, if one was opened, without delaying the response. */
export const closeAdminDatabase = createMiddleware<AppEnv>(async (c, next) => {
    try {
        await next();
    } finally {
        const pending = c.get('dbAdmin');
        if (pending) {
            const closing = pending.then(
                (client) =>
                    client
                        .end()
                        .catch((error: unknown) =>
                            console.error(
                                'Could not close the database client',
                                error,
                            ),
                        ),
                // The connection never opened; the route already reported that failure.
                () => undefined,
            );
            waitUntil(c, closing);
        }
    }
});
