// Specs for which /v2/admin/storage routes are mounted while STORAGE_DRAFT_ROUTES is off, as in
// production: only GET /roots and the grants routes. storage.test.ts turns it on.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import {
    SESSION_COOKIE_NAME,
    STORAGE_DRAFT_ROUTES,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import { getSession, touchSession, type SessionRow } from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import { listUserGrants } from './sql';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
}));
vi.mock('./sql', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sql')>()),
    listUserGrants: vi.fn(),
}));

const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = { ADMIN_AUTH_RATE_LIMIT: { limit: vi.fn() } } as unknown as Env;
let token: string;

function session(): SessionRow {
    return {
        user_id: '11111111-1111-1111-1111-111111111111',
        username: 'alice',
        display_name: 'Alice',
        role: 'user',
        avatar_key: null,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date(Date.now() + 60 * 60_000),
        idle_expires_at: new Date(Date.now() + 15 * 60_000),
        elevated_until: null,
        elevated: false,
    };
}

beforeEach(async () => {
    vi.resetAllMocks();
    vi.mocked(useAdminDatabase).mockResolvedValue({ query: vi.fn() } as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(new Date(Date.now() + 60_000));
    vi.mocked(listUserGrants).mockResolvedValue([]);
    vi.mocked(env.ADMIN_AUTH_RATE_LIMIT.limit).mockResolvedValue({
        success: true,
    } as never);
    ({ token } = await newSessionToken());
});

function send(method: string, path: string) {
    return createApp().request(
        `/v2/admin/storage${path}`,
        {
            method,
            headers: { Origin: ORIGIN, Cookie: `${COOKIE}=${token}` },
        },
        env,
    );
}

describe('storage mounts', () => {
    it('keeps the unfinished routes off', () => {
        expect(STORAGE_DRAFT_ROUTES).toBe(false);
    });

    it('serves GET /roots', async () => {
        const res = await send('GET', '/roots');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ roots: [] });
    });

    it.each([
        ['GET', '/list?prefix=users/'],
        ['GET', '/object?key=users/a.png'],
        ['POST', '/move'],
        ['DELETE', '/object?key=users/a.png'],
        ['POST', '/uploads'],
        ['POST', '/uploads/22222222-2222-4222-8222-222222222222/finish'],
        ['GET', '/usage'],
        ['GET', '/analytics'],
    ])('answers 404 to %s %s', async (method, path) => {
        expect((await send(method, path)).status).toBe(404);
    });
});
