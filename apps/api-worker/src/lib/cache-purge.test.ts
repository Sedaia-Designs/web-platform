// Specs for purging Cloudflare's cache by tag and by CDN URL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { purgeCache } from './cache-purge.ts';

const env = {
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
    CF_ZONE_ID: 'zone',
    CF_CACHE_PURGE_TOKEN: 'token',
};
const fetchMock = vi.fn();

beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => Response.json({ success: true }));
});

afterEach(() => vi.unstubAllGlobals());

function bodies() {
    return fetchMock.mock.calls.map(([, init]) =>
        JSON.parse((init as RequestInit).body as string),
    );
}

describe('purgeCache', () => {
    it('purges the tags, then the keys as CDN URLs, with the token', async () => {
        const result = await purgeCache(env, {
            tags: ['catalog-renders'],
            keys: ['creations/2026/renders/a/preview.webp'],
        });

        expect(result).toEqual({ status: 'purged' });
        expect(fetchMock).toHaveBeenCalledWith(
            'https://api.cloudflare.com/client/v4/zones/zone/purge_cache',
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({
                    Authorization: 'Bearer token',
                }),
            }),
        );
        expect(bodies()).toEqual([
            { tags: ['catalog-renders'] },
            {
                files: [
                    'https://assets.sedaia-designs.org/creations/2026/renders/a/preview.webp',
                ],
            },
        ]);
    });

    it('sends at most 30 URLs a request', async () => {
        const keys = Array.from({ length: 31 }, (_, i) => `creations/${i}`);

        await purgeCache(env, { keys });

        expect(bodies().map((body) => body.files.length)).toEqual([30, 1]);
    });

    it('skips without a zone or token, and with nothing to purge', async () => {
        expect(
            await purgeCache(
                { ASSETS_ORIGIN: env.ASSETS_ORIGIN },
                { tags: ['catalog-renders'] },
            ),
        ).toEqual({ status: 'skipped' });
        expect(await purgeCache(env, {})).toEqual({ status: 'skipped' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("answers Cloudflare's error, still sending the other requests", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                { success: false, errors: [{ message: 'Invalid token' }] },
                { status: 403 },
            ),
        );

        const result = await purgeCache(env, {
            tags: ['catalog-renders'],
            keys: ['creations/a'],
        });

        expect(result).toEqual({ status: 'failed', message: 'Invalid token' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('answers a network error instead of throwing', async () => {
        fetchMock.mockRejectedValue(new Error('network down'));

        expect(await purgeCache(env, { tags: ['catalog-renders'] })).toEqual({
            status: 'failed',
            message: 'network down',
        });
    });
});
