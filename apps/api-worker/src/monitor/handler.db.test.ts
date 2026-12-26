// Spec for MonitorEntrypoint's requests against a real PostgreSQL with every migration applied,
// run as sedaia_admin_api, so the recipients query is checked against that role's grants.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users and removes them afterwards.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleMonitorRequest } from './handler.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-monitor-${randomBytes(4).toString('hex')}`;
const address = (who: string) => `${PREFIX}-${who}@example.test`;

let owner: Client;
let env: Env;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

async function addAccount(
    who: string,
    role: 'user' | 'sudoer',
    { email = true, disabled = false } = {},
): Promise<void> {
    await owner.query(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required, email, disabled_at)
         VALUES ($1, $1, 'x', $2, $3, FALSE, $4, CASE WHEN $5 THEN now() END)`,
        [
            `${PREFIX}-${who}`,
            role,
            randomBytes(64),
            email ? address(who) : null,
            disabled,
        ],
    );
}

function get(path: string): Promise<Response> {
    return handleMonitorRequest(new Request(`https://api${path}`), env);
}
// endregion

describe.skipIf(!DATABASE_URL)('the monitor requests', () => {
    beforeAll(async () => {
        const url = new URL(DATABASE_URL!);
        if (!LOCAL_HOSTS.includes(url.hostname)) {
            throw new Error('TEST_DATABASE_URL must point at a local database');
        }
        owner = new Client({ connectionString: DATABASE_URL });
        await owner.connect();
        await addAccount('sudoer', 'sudoer');
        await addAccount('user', 'user');
        await addAccount('disabled', 'sudoer', { disabled: true });
        await addAccount('no-email', 'sudoer', { email: false });
        const connectionString = asAdminApi(DATABASE_URL!);
        env = {
            HYPERDRIVE: { connectionString },
            HYPERDRIVE_ADMIN: { connectionString },
        } as Env;
    });

    afterAll(async () => {
        await owner?.query(`DELETE FROM admin.users WHERE username LIKE $1`, [
            `${PREFIX}-%`,
        ]);
        await owner?.end();
    });

    it('checks the database', async () => {
        const response = await get('/database');

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ ok: true });
    });

    it('lists the addresses of enabled sudoers only', async () => {
        const response = await get('/recipients');

        expect(response.status).toBe(200);
        const { emails } = (await response.json()) as { emails: string[] };
        expect(emails.filter((email) => email.startsWith(PREFIX))).toEqual([
            address('sudoer'),
        ]);
    });
});
