import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { Client } from 'pg';
import type { AppEnv } from '../env.ts';

/**
 * Returns this request's Postgres client, connecting through Hyperdrive on first use.
 *
 * Hyperdrive pools the real connections to Neon, so a Worker opens one cheap client per
 * request instead of sharing one across requests (which Workers do not allow).
 * `closeDatabase` ends it after the response. Prefer `client.query({ text, values })`
 * with parameters over string building.
 */
export function useDatabase(c: Context<AppEnv>): Promise<Client> {
    let client = c.get('db');
    if (!client) {
        client = connect(c.env.HYPERDRIVE.connectionString);
        c.set('db', client);
    }
    return client;
}

async function connect(connectionString: string): Promise<Client> {
    const client = new Client({ connectionString });
    await client.connect();
    return client;
}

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
