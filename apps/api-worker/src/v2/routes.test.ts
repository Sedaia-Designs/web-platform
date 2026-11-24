import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';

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
