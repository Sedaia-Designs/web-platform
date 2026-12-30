import { afterEach, describe, expect, it, vi } from 'vitest';
import { revalidate } from '@solidjs/router';
import { ApiError } from '@sedaia/api';
import {
    getSession,
    guardSession,
    isUnauthorized,
    postKeepalive,
    requireUser,
} from './index';

vi.mock('~/router', () => ({
    paths: { login: () => '/login' },
}));

vi.mock('@solidjs/router', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@solidjs/router')>()),
    revalidate: vi.fn(),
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

describe('isUnauthorized', () => {
    it('recognises a 401 ApiError only', () => {
        expect(isUnauthorized(new ApiError('Signed out', 401))).toBe(true);
        expect(isUnauthorized(new ApiError('Forbidden', 403))).toBe(false);
        expect(isUnauthorized(new Error('401'))).toBe(false);
    });
});

describe('guardSession', () => {
    afterEach(() => {
        vi.mocked(revalidate).mockClear();
    });

    it('passes a result through', async () => {
        await expect(guardSession(Promise.resolve('ok'))).resolves.toBe('ok');
        expect(revalidate).not.toHaveBeenCalled();
    });

    it('revalidates requireUser on a 401, then rethrows', async () => {
        const error = new ApiError('Could not save', 401);
        await expect(guardSession(Promise.reject(error))).rejects.toBe(error);
        expect(revalidate).toHaveBeenCalledWith(requireUser.key);
    });

    it('leaves the session alone for other failures', async () => {
        const error = new ApiError('Could not save', 500);
        await expect(guardSession(Promise.reject(error))).rejects.toBe(error);
        expect(revalidate).not.toHaveBeenCalled();
    });
});
