import { afterEach, describe, expect, it, vi } from 'vitest';
import { asyncFetch, fetchApi } from './fetch-api.js';

describe('fetchApi', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches and returns JSON from the API route', async () => {
    const data = { id: 1 };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => data,
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchApi<typeof data>({ apiRoute: 'users/1' })).resolves.toEqual(data);
    expect(fetchMock).toHaveBeenCalledWith('/v1/portfolio/users/1');
  });

  it('reports unsuccessful HTTP responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));

    await expect(
      fetchApi({ apiRoute: 'users/1', errorMessage: 'Unable to load user' }),
    ).rejects.toThrow('Unable to load user: 404');
  });

  it('keeps the previous helper name available', () => {
    expect(asyncFetch).toBe(fetchApi);
  });
});
