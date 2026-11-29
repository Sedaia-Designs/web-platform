import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { creationRender, fakeCatalogs, testEnv } from '~/test/fixtures';

const env = {} as Env;

beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => {}));

const get = (path: string, origin?: string) =>
    createApp().request(
        path,
        origin ? { headers: { Origin: origin } } : {},
        env,
    );

describe('/v2/health', () => {
    it('answers ok', async () => {
        const res = await get('/v2/health');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ message: 'ok' });
    });

    it('allows the public Sedaia origins without credentials', async () => {
        const res = await get('/v2/health', 'https://sedaia-designs.org');
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
            'https://sedaia-designs.org',
        );
        expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    });
});

describe('/v2/admin', () => {
    it('has no route at /v2/admin itself', async () => {
        const res = await get('/v2/admin');
        expect(res.status).toBe(404);
    });

    it('answers /v2/admin/session with 401 without a session cookie', async () => {
        const res = await get('/v2/admin/session');
        expect(res.status).toBe(401);
    });

    // adminCsrf
    describe('cross-site form posts', () => {
        const formPost = (origin: string) =>
            createApp().request(
                '/v2/admin/logout',
                {
                    method: 'POST',
                    headers: {
                        Origin: origin,
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                    body: 'a=1',
                },
                env,
            );

        it('rejects a form post from another site with 403', async () => {
            const res = await formPost('https://evil.example');
            expect(res.status).toBe(403);
        });

        it('lets a form post from the admin app through to the route', async () => {
            const res = await formPost('http://localhost:3004');
            expect(res.status).toBe(401);
        });
    });

    it.each([
        'https://admin.sedaia-designs.org',
        'http://localhost:3004',
        'http://127.0.0.1:3004',
    ])('allows credentialed requests from %s', async (origin) => {
        const res = await get('/v2/admin/session', origin);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
        expect(res.headers.get('Access-Control-Allow-Credentials')).toBe(
            'true',
        );
    });

    it.each([
        'https://sedaia-designs.org',
        'http://localhost:3002',
        'http://admin.sedaia-designs.org',
    ])('rejects %s', async (origin) => {
        const res = await get('/v2/admin/session', origin);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    it('allows PUT and DELETE with a JSON body in preflight', async () => {
        const res = await createApp().request(
            '/v2/admin/session',
            {
                method: 'OPTIONS',
                headers: {
                    Origin: 'http://localhost:3004',
                    'Access-Control-Request-Method': 'DELETE',
                    'Access-Control-Request-Headers': 'Content-Type',
                },
            },
            env,
        );
        expect(res.headers.get('Access-Control-Allow-Methods')).toContain(
            'PUT',
        );
        expect(res.headers.get('Access-Control-Allow-Methods')).toContain(
            'DELETE',
        );
        expect(res.headers.get('Access-Control-Allow-Headers')).toContain(
            'Content-Type',
        );
    });
});

describe('/v2/creations', () => {
    const rendersOf =
        (...entries: ReturnType<typeof creationRender>[]) =>
        (path: string, init: RequestInit = {}) =>
            createApp({
                catalogs: () =>
                    fakeCatalogs({
                        creationRenders: { renders: async () => entries },
                    }),
            }).request(path, init, testEnv);

    it('returns the published render catalog with public cache headers', async () => {
        const entry = creationRender('sakura', '2020-05-01');
        const res = await rendersOf(entry)('/v2/creations/renders');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([entry]);
        expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
        expect(res.headers.get('CDN-Cache-Control')).not.toBeNull();
    });

    it('allows the public Sedaia origins without credentials', async () => {
        const res = await rendersOf()('/v2/creations/renders', {
            headers: { Origin: 'https://sakura-sedaia.com' },
        });
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
            'https://sakura-sedaia.com',
        );
        expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    });

    it('limits the latest renders and sorts them by publish date', async () => {
        const get = rendersOf(
            creationRender('old', '2020-01-01'),
            creationRender('new', '2024-01-01'),
            creationRender('middle', '2022-01-01'),
        );

        const res = await get('/v2/creations/renders/latest/2');
        expect(res.status).toBe(200);
        const slugs = ((await res.json()) as { slug: string }[]).map(
            ({ slug }) => slug,
        );
        expect(slugs).toEqual(['new', 'middle']);

        expect(await (await get('/v2/creations/renders/latest/0')).text()).toBe(
            '[]',
        );
    });

    it.each(['-1', 'nope', '1.5', '99999999999'])(
        'answers 400 to latest/%s without caching it',
        async (n) => {
            const res = await rendersOf()(`/v2/creations/renders/latest/${n}`);
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({
                code: 'invalid_request',
                message: 'n must be a nonnegative integer',
            });
            expect(res.headers.get('Cache-Control')).toBeNull();
        },
    );

    it('is left out of the public OpenAPI document', async () => {
        const res = await rendersOf()('/v1/openapi.json');
        const doc = (await res.json()) as { paths: Record<string, unknown> };
        expect(
            Object.keys(doc.paths).filter((path) => path.startsWith('/v2')),
        ).toEqual([]);
    });
});
