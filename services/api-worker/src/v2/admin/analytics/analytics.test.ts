// Specs for the /v2/admin/analytics routes. The SQL is covered by analytics.db.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { useAdminDatabase } from '../lib/client.ts';
import { getSession, touchSession, type SessionRow } from '../lib/sql.ts';
import { newSessionToken } from '../lib/tokens.ts';
import { MAX_RANGE_DAYS, resolveRange } from './index.ts';
import { readEvents, readPages, readStorage } from './sql.ts';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
}));
vi.mock('./sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sql.ts')>()),
    readEvents: vi.fn(),
    readPages: vi.fn(),
    readStorage: vi.fn(),
}));

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = {
    ADMIN_AUTH_RATE_LIMIT: { limit: vi.fn() },
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
} as unknown as Env;

let token: string;

function session(): SessionRow {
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
        absolute_expires_at: new Date('2026-12-26T16:00:00Z'),
        idle_expires_at: new Date('2026-12-26T12:15:00Z'),
        elevated_until: null,
        elevated: false,
    } as SessionRow;
}

function get(path: string, { signedIn = true } = {}) {
    const headers: Record<string, string> = { Origin: ORIGIN };
    if (signedIn) headers.Cookie = `${COOKIE}=${token}`;
    return createApp().request(`/v2/admin/analytics${path}`, { headers }, env);
}

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(getSession).mockResolvedValue(session());
    vi.mocked(touchSession).mockResolvedValue(new Date());
    ({ token } = await newSessionToken());
});

describe('resolveRange', () => {
    const now = new Date('2026-12-26T10:00:00Z');

    it('defaults to the last 30 days', () => {
        expect(resolveRange({}, now)).toEqual({
            ok: true,
            range: { from: '2026-11-27', to: '2026-12-26' },
        });
        expect(resolveRange({ to: '2026-01-31' }, now)).toEqual({
            ok: true,
            range: { from: '2026-01-02', to: '2026-01-31' },
        });
    });

    it('refuses a backwards or overlong range', () => {
        expect(
            resolveRange({ from: '2026-12-02', to: '2026-12-01' }, now).ok,
        ).toBe(false);
        expect(
            resolveRange({ from: '2025-01-01', to: '2026-12-26' }, now),
        ).toEqual({
            ok: false,
            message: `A range can cover at most ${MAX_RANGE_DAYS} days`,
        });
    });
});

describe('/v2/admin/analytics', () => {
    it('answers 401 without a session', async () => {
        const res = await get('/events', { signedIn: false });
        expect(res.status).toBe(401);
        expect(readEvents).not.toHaveBeenCalled();
    });

    it('lists the sites with their production hosts', async () => {
        const res = await get('/sites');
        expect(res.status).toBe(200);
        expect(await res.json()).toContainEqual({
            id: 'portfolio',
            hosts: ['sakura-sedaia.com'],
        });
    });

    it('reads events for any signed-in account, with its filters', async () => {
        vi.mocked(readEvents).mockResolvedValue({
            daily: [],
            totals: [],
            updatedAt: null,
        });
        const res = await get(
            '/events?from=2026-12-01&to=2026-12-07&site=business&name=download',
        );
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            from: '2026-12-01',
            to: '2026-12-07',
            daily: [],
            totals: [],
            updatedAt: null,
        });
        expect(readEvents).toHaveBeenCalledWith(db, {
            from: '2026-12-01',
            to: '2026-12-07',
            site: 'business',
            name: 'download',
        });
    });

    it.each([
        '/events?from=2026-13-01',
        '/events?site=nope',
        '/events?name=Bad%20Name',
        '/pages?from=2026-12-02&to=2026-12-01',
        '/pages?site=docs&host=docs.sedaia-designs.org',
        '/storage?bucket=',
    ])('answers 400 to %s', async (path) => {
        const res = await get(path);
        expect(res.status).toBe(400);
        expect(await res.json()).toHaveProperty('error');
    });

    it('reads pages and storage', async () => {
        vi.mocked(readPages).mockResolvedValue({
            daily: [{ day: '2026-12-26', views: 3, visits: 1 }],
            topPaths: [],
            updatedAt: '2026-12-26T09:00:00.000Z',
        });
        vi.mocked(readStorage).mockResolvedValue({
            daily: [],
            latest: [],
            updatedAt: null,
        });

        const pages = await get(
            '/pages?from=2026-12-26&to=2026-12-26&host=sedaia-designs.org',
        );
        expect(pages.status).toBe(200);
        expect(readPages).toHaveBeenCalledWith(db, {
            from: '2026-12-26',
            to: '2026-12-26',
            hosts: ['sedaia-designs.org'],
        });

        await get('/pages?from=2026-12-26&to=2026-12-26&site=portfolio');
        expect(readPages).toHaveBeenLastCalledWith(db, {
            from: '2026-12-26',
            to: '2026-12-26',
            hosts: ['sakura-sedaia.com'],
        });

        const storage = await get('/storage?from=2026-12-26&to=2026-12-26');
        expect(storage.status).toBe(200);
        expect(readStorage).toHaveBeenCalledWith(db, {
            from: '2026-12-26',
            to: '2026-12-26',
            bucket: undefined,
        });
    });
});
