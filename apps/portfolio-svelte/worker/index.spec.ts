// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteOrigins } from '@sedaia/ui/sites';
import worker, { SECURITY_HEADERS, type Context, type Env } from './index';

const ORIGIN = 'https://www.sakura-sedaia.com';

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
        CANONICAL_ORIGIN: ORIGIN,
        REDIRECT_HOSTS: ['sakura-sedaia.com'],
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
const renders = () =>
    new Response('{"renders":[]}', {
        headers: {
            'Cache-Control': 'public, max-age=60',
            'CDN-Cache-Control':
                'public, max-age=300, stale-while-revalidate=86400',
            'Cache-Tag': 'renders',
        },
    });

const notFound = () => new Response(null, { status: 404 });

beforeEach(() => {
    cache = new MemoryCache();
    pending = [];
    vi.stubGlobal('caches', { default: cache });
});
afterEach(() => vi.unstubAllGlobals());

describe('portfolio worker', () => {
    it('serves the prerendered site with the security headers', async () => {
        const bindings = env();
        const res = await get('/robots.txt', bindings);

        expect(await res.text()).toBe('page');
        expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
        for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
            expect(res.headers.get(name)).toBe(value);
        }
    });

    describe('page policy', () => {
        const POLICY =
            "default-src 'self'; script-src 'self' 'sha256-abc='; style-src 'self'";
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
            const res = await get('/', bindings);
            const header = res.headers.get('Content-Security-Policy') ?? '';

            expect(header).toMatch(
                /^default-src 'self'; script-src 'self' 'sha256-abc=' 'nonce-[A-Za-z0-9+/]{22}=='; style-src 'self'; frame-ancestors 'none'$/,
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
    });

    it('lets browsers keep hashed build files', async () => {
        const res = await get('/_app/immutable/entry/start.abc123.js');
        expect(res.headers.get('Cache-Control')).toBe(
            'public, max-age=31536000, immutable',
        );
    });

    it('sends a path without a file to the same path on the business site', async () => {
        const bindings = env();
        bindings.ASSETS.fetch.mockImplementation(async () => notFound());
        const res = await get('/products/sakura-character-rig?x=1', bindings);
        expect(res.status).toBe(308);
        expect(res.headers.get('Location')).toBe(
            `${siteOrigins.business}/products/sakura-character-rig?x=1`,
        );
        expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    });

    it("keeps the 404 of SvelteKit's own missing files", async () => {
        const bindings = env();
        bindings.ASSETS.fetch.mockImplementation(async () => notFound());
        const res = await get('/_app/immutable/entry/gone.js', bindings);
        expect(res.status).toBe(404);
        expect(res.headers.has('Location')).toBe(false);
    });

    it('sends the apex to the canonical www origin, keeping the path and query', async () => {
        const res = await worker.fetch(
            new Request('https://sakura-sedaia.com/?x=1'),
            env(),
            ctx,
        );
        expect(res.status).toBe(308);
        expect(res.headers.get('Location')).toBe(`${ORIGIN}/?x=1`);
    });

    it.each(['/v1/creations/renders', '/v2/creations/renders/latest/5'])(
        'passes %s to the API',
        async (path) => {
            const bindings = env();
            const res = await get(path, bindings);
            expect(await res.text()).toBe('api');
            expect(bindings.API.fetch).toHaveBeenCalledOnce();
            expect(bindings.ASSETS.fetch).not.toHaveBeenCalled();
        },
    );

    it.each([
        '/v2/admin/session',
        '/v2/ci/releases',
        '/v2/products/sakura-character-rig',
        '/v2/analytics/events',
    ])('keeps %s off the API', async (path) => {
        const bindings = env();
        await get(path, bindings);
        expect(bindings.API.fetch).not.toHaveBeenCalled();
        expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
    });

    it("caches what the API marks cacheable, for the CDN lifetime, with the API's tag", async () => {
        const bindings = env();
        bindings.API.fetch.mockImplementation(async () => renders());

        const first = await get('/v2/creations/renders', bindings);
        const stored = cache.entries.get(`${ORIGIN}/v2/creations/renders`);
        expect(stored?.headers.get('Cache-Control')).toBe(
            'public, max-age=300',
        );
        expect(stored?.headers.get('Cache-Tag')).toBe('renders');
        expect(stored?.headers.has('CDN-Cache-Control')).toBe(false);

        const second = await get('/v2/creations/renders', bindings);
        expect(bindings.API.fetch).toHaveBeenCalledOnce();
        for (const res of [first, second]) {
            expect(await res.text()).toBe('{"renders":[]}');
            // Browsers get the API's own lifetime and none of the shared-cache headers
            expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
            expect(res.headers.has('CDN-Cache-Control')).toBe(false);
            expect(res.headers.has('Cache-Tag')).toBe(false);
            expect(res.headers.has('X-Browser-Cache-Control')).toBe(false);
        }
    });

    it('answers a HEAD from a cached GET without a body', async () => {
        const bindings = env();
        bindings.API.fetch.mockImplementation(async () => renders());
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
        await get('/v1/creations/a', bindings);
        await get('/v1/creations/b', bindings);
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
