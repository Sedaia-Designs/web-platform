// Specs for POST /v2/admin/logout.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import {
    getSession,
    revokeSession,
    touchSession,
    writeAudit,
    type SessionRow,
} from '../lib/sql.ts';
import { newSessionToken, sessionPublicId } from '../lib/tokens.ts';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    revokeSession: vi.fn(),
    writeAudit: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = {} as Env;

let token: string;
let hash: Uint8Array;

beforeEach(async () => {
    // Reset, not just clear, so one test's mocked row can't leak into the next.
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(revokeSession).mockResolvedValue(undefined);
    ({ token, hash } = await newSessionToken());
});

/** A live stage 2 session. */
function session(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: '11111111-1111-1111-1111-111111111111',
        username: 'sakura',
        display_name: 'Sakura',
        role: 'user',
        avatar_key: null,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date(Date.now() + 4 * 60 * 60_000),
        idle_expires_at: new Date(Date.now() + 15 * 60_000),
        elevated_until: null,
        elevated: false,
        ...overrides,
    };
}

function logout({ cookie = token }: { cookie?: string | null } = {}) {
    const headers: Record<string, string> = { Origin: ORIGIN };
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return createApp().request(
        '/v2/admin/logout',
        { method: 'POST', headers },
        env,
    );
}

/** True when the response deletes the session cookie. */
function clearsCookie(res: Response): boolean {
    const header = res.headers.get('Set-Cookie') ?? '';
    return header.startsWith(`${COOKIE}=;`) && /Max-Age=0/i.test(header);
}

describe('POST /logout', () => {
    it('answers 204 with no body', async () => {
        const res = await logout();
        expect(res.status).toBe(204);
        expect(await res.text()).toBe('');
    });

    it("revokes the cookie's session", async () => {
        await logout();
        expect(revokeSession).toHaveBeenCalledWith(db, hash);
    });

    it('audits the sign-out under the session that ended', async () => {
        await logout();

        expect(writeAudit).toHaveBeenCalledTimes(1);
        expect(vi.mocked(writeAudit).mock.calls[0]![1]).toMatchObject({
            userId: '11111111-1111-1111-1111-111111111111',
            username: 'sakura',
            action: 'auth.logout',
            result: 'success',
            sessionId: await sessionPublicId(hash),
        });
    });

    it('deletes the session cookie', async () => {
        const res = await logout();
        expect(clearsCookie(res)).toBe(true);
    });

    it('answers 401 without a session cookie', async () => {
        const res = await logout({ cookie: null });
        expect(res.status).toBe(401);
        expect(revokeSession).not.toHaveBeenCalled();
        expect(writeAudit).not.toHaveBeenCalled();
    });

    it('answers 401 to a stage 1 session, without revoking it', async () => {
        vi.mocked(getSession).mockResolvedValue(
            session({ stage: 'password_verified' }),
        );
        const res = await logout();
        expect(res.status).toBe(401);
        expect(revokeSession).not.toHaveBeenCalled();
    });
});
