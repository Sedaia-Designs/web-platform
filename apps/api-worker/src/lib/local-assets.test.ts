// Specs for the local-dev /creations/* route: served from the simulated R2 bucket when it has
// the file, from the CDN when it doesn't, and absent unless LOCAL_ASSETS is set.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';

const PATH = '/creations/2026/renders/camping/thumbnail.webp';
const bucket = { get: vi.fn() };

function envWith(flag?: string): Env {
    return {
        ASSETS_BUCKET: bucket,
        ASSETS_ORIGIN: 'https://assets.example.org',
        LOCAL_ASSETS: flag,
    } as unknown as Env;
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('GET /creations/*', () => {
    it('answers 404 without touching R2 or the CDN unless LOCAL_ASSETS is true', async () => {
        const cdn = vi.fn();
        vi.stubGlobal('fetch', cdn);

        for (const flag of [undefined, 'false']) {
            const res = await createApp().request(PATH, {}, envWith(flag));
            expect(res.status).toBe(404);
        }
        expect(bucket.get).not.toHaveBeenCalled();
        expect(cdn).not.toHaveBeenCalled();
    });

    it('serves a file from the local bucket', async () => {
        bucket.get.mockResolvedValue({
            body: new Blob(['webp']).stream(),
            httpEtag: '"abc"',
            writeHttpMetadata: (headers: Headers) =>
                headers.set('Content-Type', 'image/webp'),
        });

        const res = await createApp().request(PATH, {}, envWith('true'));

        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toBe('image/webp');
        expect(res.headers.get('ETag')).toBe('"abc"');
        expect(await res.text()).toBe('webp');
        expect(bucket.get).toHaveBeenCalledWith(
            'creations/2026/renders/camping/thumbnail.webp',
            expect.anything(),
        );
    });

    it('answers 304 when the local copy still matches', async () => {
        bucket.get.mockResolvedValue({
            httpEtag: '"abc"',
            writeHttpMetadata: () => {},
        });

        const res = await createApp().request(
            PATH,
            { headers: { 'If-None-Match': '"abc"' } },
            envWith('true'),
        );

        expect(res.status).toBe(304);
    });

    it('fetches a file the local bucket lacks from the CDN', async () => {
        bucket.get.mockResolvedValue(null);
        const cdn = vi.fn(
            async () =>
                new Response('from cdn', {
                    headers: { 'Content-Type': 'image/webp' },
                }),
        );
        vi.stubGlobal('fetch', cdn);

        const res = await createApp().request(
            PATH,
            { headers: { 'If-None-Match': '"old"', Cookie: 'secret=1' } },
            envWith('true'),
        );

        expect(res.status).toBe(200);
        expect(await res.text()).toBe('from cdn');
        const [url, init] = cdn.mock.calls[0] as unknown as [
            string,
            { headers: Headers },
        ];
        expect(url).toBe(`https://assets.example.org${PATH}`);
        expect(init.headers.get('If-None-Match')).toBe('"old"');
        expect(init.headers.get('Cookie')).toBeNull();
    });
});
