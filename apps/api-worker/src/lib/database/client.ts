import type { Context } from 'hono';
import { Client } from 'pg';
import type { AppEnv } from '../../env.ts';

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

export async function connect(connectionString: string): Promise<Client> {
    const client = new Client({ connectionString });
    await client.connect();
    return client;
}
