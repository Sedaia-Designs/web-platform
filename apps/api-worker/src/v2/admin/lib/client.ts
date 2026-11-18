import type { Client } from 'pg';
import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import { connect } from '~/lib/database/client.ts';

/**
 * Retrieves the admin database client from the context, creating and storing it
 * if one does not already exist.
 *
 * @param c The application context containing environment bindings and cached values.
 * @return A promise that resolves to the admin database client.
 */
export function useAdminDatabase(c: Context<AppEnv>): Promise<Client> {
    let client = c.get('dbAdmin');
    if (!client) {
        client = connect(c.env.HYPERDRIVE_ADMIN.connectionString);
        c.set('dbAdmin', client);
    }
    return client;
}

export function requestMeta(c: Context) {
    return {
        ip: c.req.header('CF-Connecting-IP') ?? null,
        userAgent: c.req.header('User-Agent')?.slice(0, 512) ?? null,
    };
}
