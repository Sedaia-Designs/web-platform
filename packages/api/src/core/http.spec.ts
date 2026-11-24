import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ApiError,
    createRoutes,
    errorMessage,
    fetchJson,
    fetchMessage,
    joinPath,
} from './http.js';

function stubFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('routes', () => {
    it('builds routes under a base path', () => {
        const route = createRoutes('/v2/admin');
        expect(route()).toBe('/v2/admin');
        expect(route('/auth')).toBe('/v2/admin/auth');
    });

    it('encodes each joined segment', () => {
        expect(joinPath('/v1/products', 'beta', 'B1', 'a b/c.zip')).toBe(
            '/v1/products/beta/B1/a%20b%2Fc.zip',
        );
    });
});

describe('fetchJson', () => {
    it('passes no init when none is given', async () => {
        const fetchMock = stubFetch(new Response('{"a":1}'));
        await expect(fetchJson('/v1/x', 'Failed')).resolves.toEqual({ a: 1 });
        expect(fetchMock).toHaveBeenCalledWith('/v1/x');
    });

    it('throws an ApiError carrying the status', async () => {
        stubFetch(new Response('', { status: 503 }));
        const error = await fetchJson('/v1/x', 'Failed').catch((e) => e);
        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({
            status: 503,
            message: 'Failed: 503',
            body: undefined,
        });
    });

    it("keeps a failed response's JSON body", async () => {
        stubFetch(
            Response.json({ error: 'Confirmation required' }, { status: 403 }),
        );
        const error = await fetchJson('/v2/x', 'Failed').catch((e) => e);
        expect(error).toMatchObject({
            status: 403,
            body: { error: 'Confirmation required' },
        });
    });
});

describe('fetchMessage', () => {
    it('wraps a plain-text body and forwards init', async () => {
        const fetchMock = stubFetch(new Response('Hello'));
        await expect(
            fetchMessage('/v2/x', 'Failed', { cache: 'no-store' }),
        ).resolves.toEqual({ message: 'Hello' });
        expect(fetchMock).toHaveBeenCalledWith('/v2/x', { cache: 'no-store' });
    });
});

describe('errorMessage', () => {
    it('reads errors and stringifies anything else', () => {
        expect(errorMessage(new Error('boom'))).toBe('boom');
        expect(errorMessage(404)).toBe('404');
    });
});
