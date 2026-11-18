import type { Client } from 'pg';
import type { Context } from 'hono';
import type { AppEnv } from '../../../env.ts';
import { connect } from '../../../lib/database/client.ts';

export function useAdminDatabase(c: Context<AppEnv>): Promise<Client> {
    let client = c.get('dbAdmin');
    if (!client) {
        client = connect(c.env.HYPERDRIVE_ADMIN.connectionString);
        c.set('dbAdmin', client);
    }
    return client;
}
