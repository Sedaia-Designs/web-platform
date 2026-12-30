// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CDN_ORIGIN } from '@sedaia/ui/config';
import worker, { SECURITY_HEADERS, type Context, type Env } from './index';

const ORIGIN = 'https://www.sedaia-designs.org';

/** An in-memory stand-in for `caches.default`. */
class MemoryCache {
    entries = new Map<string, Response>();
    async match(request: Request) {
        return this.entries.get(request.url)?.clone();
    }
    async put(request: Request, response: Response) {
        this.entries.set(request.url, response.clone());
    }
}

let cache: MemoryCache;
let pending: Promise<unknown>[];

function env() {
    return {
        ASSETS: {
            fetch: vi.fn(async (_request: Request) => new Response('page')),
        },
        API: {
            fetch: vi.fn(async (_request: Request) => new Response('api')),
        },
        ASSETS_ORIGIN: CDN_ORIGIN,
        CANONICAL_ORIGIN: ORIGIN,
        REDIRECT_HOSTS: ['sedaia-designs.org'],
    } satisfies Env;
}

const ctx: Context = { waitUntil: (promise) => void pending.push(promise) };

async function get(path: string, bindings = env(), init?: RequestInit) {
    const res = await worker.fetch(
        new Request(new URL(path, ORIGIN), init),
        bindings,
        ctx,
    );
    await Promise.all(pending);
    return res;
}

/** A cacheable API response, as `publicCacheHeaders` marks one. */
const catalog = () =>
    new Response('{"branches":[]}', {
        headers: {
            'Cache-Control': 'public, max-age=60',
            'CDN-Cache-Control':
                'public, max-age=300, stale-while-revalidate=86400',
            'Cache-Tag': 'catalog-releases-sakura-character-rig',
        },
    });

beforeEach(() => {
    cache = new MemoryCache();
    pending = [];
    vi.stubGlobal('caches', { default: cache });
});
afterEach(() => vi.unstubAllGlobals());

describe('business worker', () => {
    it('serves the prerendered site with the security headers', async () => {
        const bindings = env();
        const res = await get('/products', bindings);

        expect(await res.text()).toBe('page');
        expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
        for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
            expect(res.headers.get(name)).toBe(value);
        }
    });

    describe('page policy', () => {
        const POLICY =
            "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com 'sha256-abc='; style-src 'self'";
        const page = () =>
            new Response(
                `<html><head><meta http-equiv="content-security-policy" content="${POLICY}"></head><body>hi</body></html>`,
                {
                    headers: {
                        'Content-Type': 'text/html; charset=utf-8',
                        ETag: '"e1"',
                        'Last-Modified': 'Mon, 28 Dec 2026 00:00:00 GMT',
                    },
                },
            );

        const nonceOf = (res: Response) =>
            /'nonce-([^']+)'/.exec(
                res.headers.get('Content-Security-Policy') ?? '',
            )?.[1];

        it('moves the meta policy into a header with frame-ancestors and a nonce', async () => {
            const bindings = env();
            bindings.ASSETS.fetch.mockImplementation(async () => page());
            const res = await get('/legal/privacy', bindings);
            const header = res.headers.get('Content-Security-Policy') ?? '';

            expect(header).toMatch(
                /^default-src 'self'; script-src 'self' https:\/\/static\.cloudflareinsights\.com 'sha256-abc=' 'nonce-[A-Za-z0-9+/]{22}=='; style-src 'self'; frame-ancestors 'none'$/,
            );
            const html = await res.text();
            expect(html).not.toContain('http-equiv');
            expect(html).toContain('<body>hi</body>');
        });

        it('uses a new nonce for each response and drops the validators', async () => {
            const bindings = env();
            bindings.ASSETS.fetch.mockImplementation(async () => page());
            const first = await get('/', bindings);
            const second = await get('/', bindings);

            expect(nonceOf(first)).toBeTruthy();
            expect(nonceOf(first)).not.toBe(nonceOf(second));
            expect(first.headers.has('ETag')).toBe(false);
            expect(first.headers.has('Last-Modified')).toBe(false);
        });

        it('fetches pages whole, so a 304 never pairs an old page with a new nonce', async () => {
            const bindings = env();
            bindings.ASSETS.fetch.mockImplementation(async () => page());
            await get('/', bindings, {
                headers: { 'If-None-Match': '"e1"', Range: 'bytes=0-1' },
            });
            const [sent] = bindings.ASSETS.fetch.mock.calls[0]!;
            expect(sent.headers.has('If-None-Match')).toBe(false);
            expect(sent.headers.has('Range')).toBe(false);
        });

        it('answers a HEAD with the page headers and no body', async () => {
            const bindings = env();
            bindings.ASSETS.fetch.mockImplementation(async () => page());
            const res = await get('/', bindings, { method: 'HEAD' });
            expect(bindings.ASSETS.fetch.mock.calls[0]![0].method).toBe('GET');
            expect(nonceOf(res)).toBeTruthy();
            expect(res.body).toBeNull();
        });

        it('keeps the 404 status of the not-found page', async () => {
            const bindings = env();
            bindings.ASSETS.fetch.mockImplementation(
                async () =>
                    new Response(await page().text(), {
                        status: 404,
                        headers: { 'Content-Type': 'text/html' },
                    }),
            );
            const res = await get('/no-such-page', bindings);
            expect(res.status).toBe(404);
            expect(nonceOf(res)).toBeTruthy();
        });
    });

    it('lets browsers keep hashed build files', async () => {
        const res = await get('/_app/immutable/entry/start.abc123.js');
        expect(res.headers.get('Cache-Control')).toBe(
            'public, max-age=31536000, immutable',
        );
    });

    it('keeps the 404 status of a path without a page', async () => {
        const bindings = env();
        bindings.ASSETS.fetch.mockResolvedValue(
            new Response('not found page', { status: 404 }),
        );
        const res = await get('/no-such-page', bindings);
        expect(res.status).toBe(404);
        expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    });

    it('sends the apex to the canonical www origin, keeping the path and query', async () => {
        const res = await worker.fetch(
            new Request('https://sedaia-designs.org/products?x=1'),
            env(),
            ctx,
        );
        expect(res.status).toBe(308);
        expect(res.headers.get('Location')).toBe(`${ORIGIN}/products?x=1`);
    });

    it.each([
        ['/images/headers/a.avif', 307],
        ['/downloads/sacr.zip', 307],
        ['/creations/2025/renders/a/preview.webp', 308],
    ])('redirects %s to the CDN with a %i', async (path, status) => {
        const res = await get(`${path}?v=1`);
        expect(res.status).toBe(status);
        expect(res.headers.get('Location')).toBe(`${CDN_ORIGIN}${path}?v=1`);
    });

    it('serves the renders page itself, not the CDN', async () => {
        const bindings = env();
        const res = await get('/creations/renders', bindings);
        expect(res.status).toBe(200);
        expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
    });

    it('redirects moved pages of the old site', async () => {
        const res = await get('/products/sakura-character-rig?branch=beta');
        expect(res.status).toBe(308);
        expect(res.headers.get('Location')).toBe(
            '/products/assets/sakura-character-rig?branch=beta',
        );
    });

    it.each([
        '/v1/creations/renders',
        '/v2/creations/renders/latest/5',
        '/v2/products/sakura-character-rig',
    ])('passes %s to the API', async (path) => {
        const bindings = env();
        const res = await get(path, bindings);
        expect(await res.text()).toBe('api');
        expect(bindings.API.fetch).toHaveBeenCalledOnce();
        expect(bindings.ASSETS.fetch).not.toHaveBeenCalled();
    });

    it.each(['/v2/admin/session', '/v2/ci/releases', '/v2/health'])(
        'keeps %s off the API',
        async (path) => {
            const bindings = env();
            await get(path, bindings);
            expect(bindings.API.fetch).not.toHaveBeenCalled();
            expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
        },
    );

    it('passes analytics events to the API uncached', async () => {
        const bindings = env();
        bindings.API.fetch.mockResolvedValue(
            new Response(null, { status: 204 }),
        );
        const res = await get('/v2/analytics/events', bindings, {
            method: 'POST',
            body: '{"events":[]}',
        });
        expect(res.status).toBe(204);
        expect(bindings.API.fetch).toHaveBeenCalledOnce();
        expect(cache.entries.size).toBe(0);
    });

    it("caches what the API marks cacheable, for the CDN lifetime, with the API's tag", async () => {
        const bindings = env();
        bindings.API.fetch.mockImplementation(async () => catalog());

        const first = await get('/v2/products/sakura-character-rig', bindings);
        const stored = cache.entries.get(
            `${ORIGIN}/v2/products/sakura-character-rig`,
        );
        expect(stored?.headers.get('Cache-Control')).toBe(
            'public, max-age=300',
        );
        expect(stored?.headers.get('Cache-Tag')).toBe(
            'catalog-releases-sakura-character-rig',
        );
        expect(stored?.headers.has('CDN-Cache-Control')).toBe(false);

        const second = await get('/v2/products/sakura-character-rig', bindings);
        expect(bindings.API.fetch).toHaveBeenCalledOnce();
        for (const res of [first, second]) {
            expect(await res.text()).toBe('{"branches":[]}');
            // Browsers get the API's own lifetime and none of the shared-cache headers
            expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
            expect(res.headers.has('CDN-Cache-Control')).toBe(false);
            expect(res.headers.has('Cache-Tag')).toBe(false);
            expect(res.headers.has('X-Browser-Cache-Control')).toBe(false);
        }
    });

    it('answers a HEAD from a cached GET without a body', async () => {
        const bindings = env();
        bindings.API.fetch.mockImplementation(async () => catalog());
        await get('/v2/creations/renders', bindings);

        const res = await get('/v2/creations/renders', bindings, {
            method: 'HEAD',
        });
        expect(bindings.API.fetch).toHaveBeenCalledOnce();
        expect(res.status).toBe(200);
        expect(res.body).toBeNull();
    });

    it('caches no error and nothing the API leaves uncached', async () => {
        const bindings = env();
        bindings.API.fetch
            .mockResolvedValueOnce(new Response('down', { status: 503 }))
            .mockResolvedValueOnce(
                new Response('{}', {
                    headers: { 'Cache-Control': 'no-store' },
                }),
            );
        await get('/v2/products/a', bindings);
        await get('/v2/products/b', bindings);
        expect(cache.entries.size).toBe(0);
    });

    it("keeps the API's own content security policy", async () => {
        const bindings = env();
        bindings.API.fetch.mockResolvedValue(
            new Response('{}', {
                headers: { 'Content-Security-Policy': "default-src 'none'" },
            }),
        );
        const res = await get('/v1/creations/renders', bindings);
        expect(res.headers.get('Content-Security-Policy')).toBe(
            "default-src 'none'",
        );
    });
});
