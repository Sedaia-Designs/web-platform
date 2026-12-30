// Spec for accepting an invite against a real PostgreSQL with every migration applied, run
// as the role production's Hyperdrive uses so its grants are checked: the invite works
// once, refused invites leave no session, and the accepted account can reset its password.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, sessions, invites and audit entries, which
// it removes afterwards.
import { createHash, randomBytes } from 'node:crypto';
import { Hono } from 'hono';
import { Client } from 'pg';
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import type { AppEnv } from '~/env';
import { errorHandler } from '~/lib/error-handler.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    createUser,
    getSession,
    getUser,
    replaceTemporaryPassword,
} from '../lib/sql.ts';
import { invite } from './invite.ts';

// Keep requestMeta, which lives in the same module
vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

/** Also the requests' user agent, to find their audit entries. */
const PREFIX = `e2e-invite-${randomBytes(4).toString('hex')}`;

let owner: Client;
let admin: Client;
let second: Client;
let users = 0;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

/** An invited account and its invite's token, a day from expiring unless set. */
async function addInvited({
    createdAt = new Date(),
    expiresAt = new Date(Date.now() + 24 * 60 * 60_000),
    revoked = false,
} = {}): Promise<{ id: string; username: string; token: string }> {
    const username = `${PREFIX}-${++users}`;
    const id = await createUser(admin, {
        username,
        displayName: 'Invited',
        email: `${username}@example.com`,
        role: 'user',
        temporaryPasswordHash: 'x',
        webauthnUserHandle: randomBytes(64),
    });
    const token = randomBytes(32).toString('base64url');
    await admin.query(
        `INSERT INTO admin.invites
             (token_hash, user_id, created_at, expires_at, revoked_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
            createHash('sha256').update(token).digest(),
            id,
            createdAt,
            expiresAt,
            revoked ? new Date() : null,
        ],
    );
    return { id, username, token };
}

/** Accepts a token over `client`, answering the response. */
async function accept(token: string, client: Client = admin) {
    vi.mocked(useAdminDatabase).mockResolvedValueOnce(client);
    const app = new Hono<AppEnv>();
    app.onError(errorHandler);
    app.route('/', invite);
    return app.request(
        '/',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': PREFIX,
            },
            body: JSON.stringify({ token }),
        },
        {} as Env,
    );
}

/** The session token the response's cookie carries, hashed. */
function sessionHash(res: Response): Uint8Array {
    const token = res.headers.get('Set-Cookie')!.match(/=([^;]+)/)![1]!;
    return new Uint8Array(createHash('sha256').update(token).digest());
}

async function counts(userId: string) {
    const { rows } = await owner.query<{ sessions: number; used: number }>(
        `SELECT (SELECT count(*)::int FROM admin.sessions WHERE user_id = $1) AS sessions,
                (SELECT count(*)::int FROM admin.invites
                  WHERE user_id = $1 AND used_at IS NOT NULL) AS used`,
        [userId],
    );
    return rows[0]!;
}

beforeAll(async () => {
    if (!DATABASE_URL) return;
    if (!LOCAL_HOSTS.includes(new URL(DATABASE_URL).hostname)) {
        throw new Error('TEST_DATABASE_URL must point at a local database');
    }
    owner = new Client({ connectionString: DATABASE_URL });
    await owner.connect();
    admin = new Client({ connectionString: asAdminApi(DATABASE_URL) });
    await admin.connect();
    second = new Client({ connectionString: asAdminApi(DATABASE_URL) });
    await second.connect();
});

// Sessions and invites go with their users; audit entries don't
afterEach(async () => {
    if (!owner) return;
    await owner.query('DELETE FROM admin.audit_log WHERE user_agent = $1', [
        PREFIX,
    ]);
    await owner.query('DELETE FROM admin.users WHERE username LIKE $1', [
        `${PREFIX}-%`,
    ]);
});

afterAll(async () => {
    if (!owner) return;
    await second.end();
    await admin.end();
    await owner.end();
});
// endregion

describe.skipIf(!DATABASE_URL)('accepting an invite', () => {
    it('works once', async () => {
        const { id, username, token } = await addInvited();

        const first = await accept(token);
        const again = await accept(token);

        expect(first.status).toBe(200);
        expect(await first.json()).toEqual({
            next: 'password-reset',
            username,
        });
        expect(again.status).toBe(401);
        expect(await counts(id)).toEqual({ sessions: 1, used: 1 });
    });

    it('works once when two accepts race', async () => {
        const { id, token } = await addInvited();

        const results = await Promise.all([
            accept(token, admin),
            accept(token, second),
        ]);

        expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
        expect(await counts(id)).toEqual({ sessions: 1, used: 1 });
    });

    it("leaves the account ready for the reset route's password change", async () => {
        const { id, username, token } = await addInvited();

        const hash = sessionHash(await accept(token));

        expect(await getSession(admin, hash, 15)).toMatchObject({
            user_id: id,
            stage: 'password_verified',
            revoked: false,
            expired: false,
        });
        expect(await getUser(admin, username)).toMatchObject({
            password_reset_required: true,
            password_expired: false,
        });
        expect(
            await replaceTemporaryPassword(
                admin,
                id,
                'new-hash',
                hash,
                randomBytes(32),
            ),
        ).toBe(true);
    });

    it('ignores the account lock', async () => {
        const { id, token } = await addInvited();
        await owner.query(
            `UPDATE admin.users SET locked_until = now() + interval '1 hour' WHERE id = $1`,
            [id],
        );

        expect((await accept(token)).status).toBe(200);
    });

    async function refused(id: string, token: string, reason: string) {
        const res = await accept(token);

        expect(res.status).toBe(401);
        expect(res.headers.get('Set-Cookie')).toBeNull();
        expect(await counts(id)).toEqual({ sessions: 0, used: 0 });
        const { rows } = await owner.query(
            `SELECT user_id, action, result, details FROM admin.audit_log
             WHERE user_agent = $1`,
            [PREFIX],
        );
        expect(rows).toEqual([
            {
                user_id: id,
                action: 'auth.invite',
                result: 'denied',
                details: { reason },
            },
        ]);
    }

    it('refuses an expired invite', async () => {
        const { id, token } = await addInvited({
            createdAt: new Date('2026-01-01T00:00:00Z'),
            expiresAt: new Date('2026-01-02T00:00:00Z'),
        });
        await refused(id, token, 'expired');
    });

    it('refuses a revoked invite', async () => {
        const { id, token } = await addInvited({ revoked: true });
        await refused(id, token, 'revoked');
    });

    it('refuses a disabled account', async () => {
        const { id, token } = await addInvited();
        await owner.query(
            'UPDATE admin.users SET disabled_at = now() WHERE id = $1',
            [id],
        );
        await refused(id, token, 'disabled');
    });

    it('refuses an account that changed its password', async () => {
        const { id, token } = await addInvited();
        await owner.query(
            `UPDATE admin.users
             SET password_reset_required = false, password_expires_at = NULL
             WHERE id = $1`,
            [id],
        );
        await refused(id, token, 'account_set_up');
    });

    it('refuses an account with a passkey', async () => {
        const { id, token } = await addInvited();
        await admin.query(
            `INSERT INTO admin.passkeys
                 (credential_id, user_id, public_key_cose, backup_eligible)
             VALUES ($1, $2, $3, false)`,
            [`${PREFIX}-key`, id, randomBytes(32)],
        );
        await refused(id, token, 'account_set_up');
    });
});
