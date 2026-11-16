import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import {
    createUserSession,
    IDLE_TIMEOUT_MS,
    SESSION_TIMEOUT_MS,
} from './admin/types.ts';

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
    it.each([
        ['/v2/admin', 'Not Implemented'],
        ['/v2/admin/auth', 'Authentication Requested'],
        ['/v2/admin/session', 'Session Validated'],
    ])('%s answers its plain-text placeholder', async (path, message) => {
        const res = await get(path);
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toMatch(/^text\/plain/);
        expect(await res.text()).toBe(message);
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

describe('createUserSession', () => {
    it('applies the 4-hour session and 5-minute idle defaults', () => {
        const createdAt = new Date('2026-11-16T12:00:00Z');
        const session = createUserSession({
            name: 'root',
            uuid: '00000000-0000-0000-0000-000000000001',
            userType: 'ROOT',
            sessionId: '00000000-0000-0000-0000-000000000002',
            tokenHash: 'hash',
            state: 'ACTIVE',
            createdAt,
            lastActivity: createdAt,
        });
        expect(session.expiresAt.getTime() - createdAt.getTime()).toBe(
            SESSION_TIMEOUT_MS,
        );
        expect(session.idleExpiresAt.getTime() - createdAt.getTime()).toBe(
            IDLE_TIMEOUT_MS,
        );
    });
});
