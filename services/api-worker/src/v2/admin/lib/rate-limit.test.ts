// Specs for the admin auth rate limit.
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '~/env';
import { adminAuthRateLimit } from './rate-limit.ts';

const limit = vi.fn();
const env = { ADMIN_AUTH_RATE_LIMIT: { limit } } as unknown as Env;
const route = vi.fn();

beforeEach(() => {
    vi.resetAllMocks();
    limit.mockResolvedValue({ success: true });
});

function app() {
    const hono = new Hono<AppEnv>();
    hono.use('/x', adminAuthRateLimit);
    hono.all('/x', (c) => {
        route();
        return c.json({ ok: true });
    });
    return hono;
}

function send(method: string, headers: Record<string, string> = {}) {
    return app().request('/x', { method, headers }, env);
}

describe('adminAuthRateLimit', () => {
    it.each(['POST', 'PUT', 'DELETE', 'PATCH'])(
        'counts a %s against the client IP',
        async (method) => {
            const res = await send(method, {
                'CF-Connecting-IP': '203.0.113.7',
            });
            expect(res.status).toBe(200);
            expect(limit).toHaveBeenCalledWith({
                key: 'admin-auth:203.0.113.7',
            });
            expect(route).toHaveBeenCalled();
        },
    );

    it.each(['GET', 'HEAD', 'OPTIONS'])(
        'lets a %s through uncounted',
        async (method) => {
            limit.mockResolvedValue({ success: false });
            const res = await send(method);
            expect(res.status).toBe(200);
            expect(limit).not.toHaveBeenCalled();
        },
    );

    it('puts requests without a client IP in one shared bucket', async () => {
        await send('POST');
        expect(limit).toHaveBeenCalledWith({ key: 'admin-auth:unknown' });
    });

    it('answers 429 with Retry-After, without running the route, once over the limit', async () => {
        limit.mockResolvedValue({ success: false });
        const res = await send('POST', { 'CF-Connecting-IP': '203.0.113.7' });
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('60');
        expect(await res.json()).toEqual({
            error: 'Too many attempts, try again later',
        });
        expect(route).not.toHaveBeenCalled();
    });
});
