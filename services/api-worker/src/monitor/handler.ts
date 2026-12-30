// The requests behind MonitorEntrypoint (entrypoint.ts), kept apart from the class so they run
// without the Workers runtime.
import type { Client } from 'pg';
import { connect } from '~/lib/database/client.ts';
import { listReviewRecipients } from '~/v2/admin/audit/sql.ts';

/** How long connecting and querying may take before the request answers 503. */
export const MONITOR_QUERY_TIMEOUT_MS = 5_000;

/**
 * Answers the uptime monitor's requests:
 *
 * - `GET /database`: runs `SELECT 1` through `HYPERDRIVE` and answers `{ ok, ms }`, 503 when
 *   it fails.
 * - `GET /recipients`: answers `{ emails }`, the addresses of the sudoers and root that
 *   `listReviewRecipients` names, read through `HYPERDRIVE_ADMIN`.
 *
 * Other paths are 404 and other methods 405. A failure is logged here, and the response never
 * carries the error.
 *
 * @param request The monitor's request. Only its method and path are read.
 * @param env The bindings the two routes connect through.
 */
export async function handleMonitorRequest(
    request: Request,
    env: Env,
): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname !== '/database' && pathname !== '/recipients') {
        return respond({ error: 'not_found' }, 404);
    }
    if (request.method !== 'GET') {
        return respond({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
    }
    return pathname === '/database' ? checkDatabase(env) : recipients(env);
}

async function checkDatabase(env: Env): Promise<Response> {
    const start = Date.now();
    try {
        await withClient(
            () => env.HYPERDRIVE.connectionString,
            (db) => db.query('SELECT 1'),
        );
        return respond({ ok: true, ms: Date.now() - start }, 200);
    } catch (error) {
        console.error('The monitor database check failed', error);
        return respond({ ok: false, ms: Date.now() - start }, 503);
    }
}

async function recipients(env: Env): Promise<Response> {
    try {
        const rows = await withClient(
            () => env.HYPERDRIVE_ADMIN.connectionString,
            listReviewRecipients,
        );
        return respond({ emails: rows.map(({ email }) => email) }, 200);
    } catch (error) {
        console.error('The monitor recipients query failed', error);
        return respond({ error: 'unavailable' }, 503);
    }
}

/**
 * Connects, runs `work` and closes the connection, rejecting once both have taken
 * `MONITOR_QUERY_TIMEOUT_MS`, so a hung pool can't hang the monitor. A connection that only
 * opens after that is closed when it does.
 */
async function withClient<T>(
    connectionString: () => string,
    work: (db: Client) => Promise<T>,
): Promise<T> {
    let client: Client | undefined;
    let abandoned = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
        client = await connect(connectionString());
        if (abandoned) {
            await close(client);
            throw new Error('Connected after the timeout');
        }
        return work(client);
    };
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
            () => reject(new Error('The database timed out')),
            MONITOR_QUERY_TIMEOUT_MS,
        );
    });
    try {
        return await Promise.race([run(), timeout]);
    } finally {
        clearTimeout(timer);
        abandoned = true;
        // pg drops the socket at once if a query is still running
        if (client) await close(client);
    }
}

/** Ends the client. A failure to close is logged and doesn't change the answer. */
async function close(client: Client): Promise<void> {
    try {
        await client.end();
    } catch (error) {
        console.error('Closing the monitor database client failed', error);
    }
}

function respond(
    body: unknown,
    status: number,
    headers: Record<string, string> = {},
): Response {
    return Response.json(body, {
        status,
        headers: { ...headers, 'Cache-Control': 'no-store' },
    });
}
