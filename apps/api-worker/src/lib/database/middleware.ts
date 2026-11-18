import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../env.ts';

/** Ends the request's database client, if one was opened, without delaying the response. */
export const closeDatabase = createMiddleware<AppEnv>(async (c, next) => {
    try {
        await next();
    } finally {
        const pending = c.get('db');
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

function waitUntil(c: Context<AppEnv>, promise: Promise<unknown>) {
    try {
        c.executionCtx.waitUntil(promise);
    } catch {
        // No ExecutionContext outside the Workers runtime (e.g. `app.request()` in tests).
        void promise;
    }
}
