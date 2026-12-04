import { createRoute, z } from '@hono/zod-openapi';
import type { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import { publicCacheHeaders } from './lib/cache-headers.ts';
import type { ErrorResponse } from '@sedaia/types/api/v1/responses';
import {
    ResourceNotFoundException,
    UpstreamServiceException,
} from './lib/errors.ts';

const env = {
    HYPERDRIVE: { connectionString: 'postgresql://unused' },
} as unknown as Env;

// Silences the request logger.
beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe('error handling', () => {
    it('answers unknown routes with a not_found ErrorResponse', async () => {
        const res = await createApp().request('/v1/missing', {}, env);

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({
            code: 'not_found',
            message: 'API route not found',
        });
    });

    it('maps ApiExceptions to their status, code and message', async () => {
        const app = createApp();
        app.get('/test/missing', () => {
            throw new ResourceNotFoundException('No such release');
        });
        app.get('/test/upstream', () => {
            throw new UpstreamServiceException();
        });

        const missing = await app.request('/test/missing', {}, env);
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({
            code: 'not_found',
            message: 'No such release',
        });

        const upstream = await app.request('/test/upstream', {}, env);
        expect(upstream.status).toBe(502);
        const body = (await upstream.json()) as ErrorResponse;
        expect(body.code).toBe('upstream_error');
    });

    it('hides unexpected errors behind a generic internal_error', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const app = createApp();
        app.get('/test/crash', () => {
            throw new Error('secret connection string');
        });

        const res = await app.request('/test/crash', {}, env);

        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({
            code: 'internal_error',
            message: 'The request could not be completed',
        });
        expect(log).toHaveBeenCalled();
    });

    it('answers failed request validation with invalid_request', async () => {
        const app = createApp();
        app.openapi(
            createRoute({
                method: 'get',
                path: '/test/validated',
                request: { query: z.object({ n: z.coerce.number().int() }) },
                responses: { 200: { description: 'OK' } },
            }),
            (c) => c.body(null, 200),
        );

        const res = await app.request('/test/validated?n=abc', {}, env);

        expect(res.status).toBe(400);
        const body = (await res.json()) as ErrorResponse;
        expect(body.code).toBe('invalid_request');
        expect(body.message).toMatch(/^n: /);
    });
});

describe('CORS on /v1', () => {
    const preflight = (origin: string) =>
        createApp().request(
            '/v1/openapi.json',
            {
                method: 'OPTIONS',
                headers: {
                    Origin: origin,
                    'Access-Control-Request-Method': 'GET',
                },
            },
            env,
        );

    it.each([
        'https://sedaia-designs.org',
        'https://dev.sakura-sedaia.com',
        'https://docs.sedaia-designs.org',
        'http://localhost:3002',
        'http://127.0.0.1:4321',
    ])('allows %s', async (origin) => {
        const res = await preflight(origin);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    });

    it.each([
        'https://evil.example',
        'http://sedaia-designs.org',
        'http://localhost:9999',
    ])('rejects %s', async (origin) => {
        const res = await preflight(origin);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });
});

describe('publicCacheHeaders', () => {
    let app: ReturnType<typeof createApp>;
    beforeEach(() => {
        app = createApp();
        app.use('/test/cache/*', publicCacheHeaders());
        app.get('/test/cache/ok', (c) => c.text('ok'));
        app.get('/test/cache/redirect', (c) =>
            c.redirect('https://assets.sedaia-designs.org/x', 302),
        );
        app.get('/test/cache/missing', () => {
            throw new ResourceNotFoundException();
        });
        app.post('/test/cache/ok', (c) => c.text('ok'));
    });

    it('marks successful GETs and redirects as cacheable', async () => {
        for (const path of ['/test/cache/ok', '/test/cache/redirect']) {
            const res = await app.request(path, {}, env);
            expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
            expect(res.headers.get('CDN-Cache-Control')).toBe(
                'public, max-age=300, stale-while-revalidate=86400',
            );
        }
    });

    it('tags responses with the cache tag given', async () => {
        app.use(
            '/test/tagged/*',
            publicCacheHeaders({ tag: 'catalog-renders' }),
        );
        app.get('/test/tagged/ok', (c) => c.text('ok'));

        const tagged = await app.request('/test/tagged/ok', {}, env);
        expect(tagged.headers.get('Cache-Tag')).toBe('catalog-renders');
        const plain = await app.request('/test/cache/ok', {}, env);
        expect(plain.headers.get('Cache-Tag')).toBeNull();
    });

    it('never caches errors or non-GET requests', async () => {
        const missing = await app.request('/test/cache/missing', {}, env);
        expect(missing.status).toBe(404);
        expect(missing.headers.get('CDN-Cache-Control')).toBeNull();

        const post = await app.request(
            '/test/cache/ok',
            { method: 'POST' },
            env,
        );
        expect(post.headers.get('CDN-Cache-Control')).toBeNull();
    });
});

describe('OpenAPI document', () => {
    it('serves a cacheable OpenAPI 3.1 document with the API tags', async () => {
        const res = await createApp().request('/v1/openapi.json', {}, env);

        expect(res.status).toBe(200);
        expect(res.headers.get('CDN-Cache-Control')).not.toBeNull();
        const doc = (await res.json()) as {
            openapi: string;
            tags: { name: string }[];
        };
        expect(doc.openapi).toBe('3.1.0');
        expect(doc.tags.map((t) => t.name)).toEqual([
            'Health',
            'Sakura Character Rig',
            'Blender Dev',
            'Creations',
        ]);
    });
});

describe('database lifecycle', () => {
    it('closes a client opened during the request', async () => {
        const end = vi.fn().mockResolvedValue(undefined);
        const app = createApp();
        app.get('/test/db', (c) => {
            c.set('db', Promise.resolve({ end } as unknown as Client));
            return c.text('ok');
        });

        await app.request('/test/db', {}, env);
        await vi.waitFor(() => expect(end).toHaveBeenCalledOnce());
    });

    it('reports a failed connection once, as the route error', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const app = createApp();
        app.get('/test/db-down', async (c) => {
            const failed = Promise.reject(new Error('connection refused'));
            c.set('db', failed);
            await failed;
            return c.text('unreachable');
        });

        const res = await app.request('/test/db-down', {}, env);
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(res.status).toBe(500);
        expect(log).toHaveBeenCalledOnce();
        expect(String(log.mock.calls[0]?.[0])).toContain(
            'Unhandled request failure',
        );
    });
});
