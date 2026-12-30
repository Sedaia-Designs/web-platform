import { describe, expect, it, vi } from 'vitest';
import {
    getLatestVersion,
    products,
    versionBasePath,
} from '../src/lib/products.ts';
import worker, { SECURITY_HEADERS, type Env } from './index.ts';

const ORIGIN = 'https://docs.sedaia-designs.org';
const ASSETS_ORIGIN = 'https://assets.sedaia-designs.org';

function env() {
    return {
        ASSETS: {
            fetch: vi.fn(async (_request: Request) => new Response('page')),
        },
        API: {
            fetch: vi.fn(async (_request: Request) => new Response('api')),
        },
        ASSETS_ORIGIN,
    } satisfies Env;
}

function get(path: string, bindings = env(), init?: RequestInit) {
    return worker.fetch(new Request(new URL(path, ORIGIN), init), bindings);
}

/** A product with versions, and one without, from the real list. */
const versioned = products.find((product) => getLatestVersion(product))!;
const unversioned = products.find((product) => !getLatestVersion(product))!;
const latestBase = versionBasePath(versioned, getLatestVersion(versioned)!);

describe('docs Worker', () => {
    it('serves the static site with the security headers', async () => {
        const bindings = env();
        const res = await get('/sacr/', bindings);
        expect(await res.text()).toBe('page');
        expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
        for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
            expect(res.headers.get(name)).toBe(value);
        }
    });

    it('passes /v1 to the API, method and body included', async () => {
        const bindings = env();
        const res = await get('/v1/health?x=1', bindings, {
            method: 'POST',
            body: 'hello',
        });
        expect(await res.text()).toBe('api');
        const [forwarded] = bindings.API.fetch.mock.calls[0];
        expect(forwarded.url).toBe(`${ORIGIN}/v1/health?x=1`);
        expect(forwarded.method).toBe('POST');
        expect(await forwarded.text()).toBe('hello');
        expect(bindings.ASSETS.fetch).not.toHaveBeenCalled();
    });

    it("keeps the API's own policy", async () => {
        const bindings = env();
        bindings.API.fetch.mockResolvedValue(
            new Response('{}', {
                headers: { 'Content-Security-Policy': "default-src 'none'" },
            }),
        );
        const res = await get('/v1/x', bindings);
        expect(res.headers.get('Content-Security-Policy')).toBe(
            "default-src 'none'",
        );
        expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    });

    it.each([
        ['/images/a/b.png?v=2', 307],
        ['/downloads/sacr.zip', 307],
        ['/creations/2024/render.png', 308],
    ])('redirects %s to the asset CDN with %i', async (path, status) => {
        const res = await get(path);
        expect(res.status).toBe(status);
        expect(res.headers.get('Location')).toBe(`${ASSETS_ORIGIN}${path}`);
    });

    it.each(['/creations/', '/creations/24/a.png', '/creations/2024/'])(
        'serves %s from the site (its 404 page)',
        async (path) => {
            const bindings = env();
            await get(path, bindings);
            expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
        },
    );

    it.each([
        [`/${versioned.id}/latest`, ''],
        [`/${versioned.id}/latest/`, ''],
        [`/${versioned.id}/latest/guides/setup`, 'guides/setup/'],
        [`/${versioned.id}/latest/guides/setup/?q=1`, 'guides/setup/?q=1'],
    ])('redirects %s to the latest version', async (path, rest) => {
        const res = await get(path);
        expect(res.status).toBe(302);
        expect(res.headers.get('Location')).toBe(
            `${ORIGIN}${latestBase}${rest}`,
        );
        expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    });

    it.each([`/unknown/latest/`, `/${unversioned.id}/latest/`])(
        'serves %s from the site (its 404 page)',
        async (path) => {
            const bindings = env();
            const res = await get(path, bindings);
            expect(res.status).toBe(200);
            expect(bindings.ASSETS.fetch).toHaveBeenCalledOnce();
        },
    );
});
