import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@sedaia/api';
import { getSession, postKeepalive } from './index';

vi.mock('~/router', () => ({
    paths: { login: () => '/login' },
}));

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('getSession', () => {
    const session = {
        username: 'sakura',
        displayName: 'Sakura',
        role: 'root',
        idleExpiresAt: '2026-11-18T12:15:00.000Z',
        absoluteExpiresAt: '2026-11-18T16:00:00.000Z',
        elevatedUntil: null,
    };

    it('fetches the session without caching', async () => {
        const fetchMock = stubFetch(Response.json(session));

        await expect(getSession()).resolves.toEqual(session);
        expect(fetchMock).toHaveBeenCalledWith('/v2/admin/session', {
            cache: 'no-store',
        });
    });

    it('throws an ApiError carrying the status when signed out', async () => {
        stubFetch(new Response('{}', { status: 401 }));

        const error = await getSession().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).status).toBe(401);
    });
});

describe('postKeepalive', () => {
    it('posts to the keepalive route and returns the new idle expiry', async () => {
        const body = { idleExpiresAt: '2026-11-18T12:30:00.000Z' };
        const fetchMock = stubFetch(Response.json(body));

        await expect(postKeepalive()).resolves.toEqual(body);
        expect(fetchMock).toHaveBeenCalledWith('/v2/admin/session/keepalive', {
            method: 'POST',
            cache: 'no-store',
        });
    });
});
