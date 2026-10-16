import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchApi } from './fetch-api.js';

describe('fetchApi', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('fetches and returns JSON from the API route', async () => {
        const data = { id: 1 };
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => data,
        });
        vi.stubGlobal('fetch', fetchMock);

        await expect(
            fetchApi<typeof data>({ apiRoute: '/v1/users/1' }),
        ).resolves.toEqual(data);
        expect(fetchMock).toHaveBeenCalledWith('/v1/users/1');
    });

    it('accepts an absolute API URL', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue({ ok: true, json: async () => ({}) });
        vi.stubGlobal('fetch', fetchMock);

        await fetchApi({ apiRoute: 'https://api.example.com/v1/users/1' });

        expect(fetchMock).toHaveBeenCalledWith(
            'https://api.example.com/v1/users/1',
        );
    });

    it('passes request options through to fetch', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({}),
        });
        vi.stubGlobal('fetch', fetchMock);

        await fetchApi({
            apiRoute: '/v1/catalog',
            requestInit: { cache: 'no-store' },
        });

        expect(fetchMock).toHaveBeenCalledWith('/v1/catalog', {
            cache: 'no-store',
        });
    });

    it('reports unsuccessful HTTP responses', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({ ok: false, status: 404 }),
        );

        await expect(
            fetchApi({
                apiRoute: '/v1/users/1',
                errorMessage: 'Unable to load user',
            }),
        ).rejects.toThrow('Unable to load user: 404');
    });
});
