// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';

const ORIGIN = 'https://admin.sedaia-designs.org';

function env() {
    return {
        ASSETS: { fetch: vi.fn(async () => new Response('index')) },
        API: { fetch: vi.fn(async () => new Response('api')) },
        ASSETS_ORIGIN: 'https://cdn.test',
    } satisfies Env;
}

afterEach(() => vi.unstubAllGlobals());

describe('admin worker', () => {
    it.each(['/v1/health', '/v2/admin/session'])(
        'passes %s to the API unchanged',
        async (path) => {
            const bindings = env();
            const request = new Request(`${ORIGIN}${path}`, {
                headers: { 'CF-Connecting-IP': '203.0.113.7' },
            });
            const res = await worker.fetch(request, bindings);
            expect(bindings.API.fetch).toHaveBeenCalledWith(request);
            expect(await res.text()).toBe('api');
            expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
        },
    );

    it("keeps the API's status and cookies", async () => {
        const bindings = env();
        const headers = new Headers();
        headers.append('Set-Cookie', 'a=1');
        headers.append('Set-Cookie', 'b=2');
        bindings.API.fetch.mockResolvedValue(
            new Response(null, { status: 401, headers }),
        );
        const res = await worker.fetch(
            new Request(`${ORIGIN}/v2/admin/session`),
            bindings,
        );
        expect(res.status).toBe(401);
        expect(res.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
    });

    it('fetches renders from the CDN without the cookie', async () => {
        const cdn = vi.fn(
            async (_url: string, _init: RequestInit) => new Response('image'),
        );
        vi.stubGlobal('fetch', cdn);
        await worker.fetch(
            new Request(`${ORIGIN}/creations/2026/a.webp?v=1`, {
                headers: { Cookie: 'session=1', 'If-None-Match': '"e"' },
            }),
            env(),
        );
        const [url, init] = cdn.mock.calls[0]!;
        expect(url).toBe('https://cdn.test/creations/2026/a.webp?v=1');
        expect([...(init.headers as Headers)]).toEqual([
            ['if-none-match', '"e"'],
        ]);
    });

    it('refuses to write to the CDN', async () => {
        const res = await worker.fetch(
            new Request(`${ORIGIN}/creations/a.webp`, { method: 'PUT' }),
            env(),
        );
        expect(res.status).toBe(405);
    });

    it('answers 404 for a missing hashed file, uncached', async () => {
        const bindings = env();
        bindings.ASSETS.fetch.mockResolvedValue(
            new Response('index', { headers: { 'Content-Type': 'text/html' } }),
        );
        const res = await worker.fetch(
            new Request(`${ORIGIN}/assets/old-123.js`),
            bindings,
        );
        expect(res.status).toBe(404);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
    });

    it('leaves every other path to the static files', async () => {
        const bindings = env();
        const res = await worker.fetch(
            new Request(`${ORIGIN}/dashboard/renders`),
            bindings,
        );
        expect(await res.text()).toBe('index');
        expect(bindings.API.fetch).not.toHaveBeenCalled();
    });
});
