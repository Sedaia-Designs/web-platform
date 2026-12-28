// Specs for POST /v2/analytics/events.
import { MAX_BATCH_EVENTS, MAX_BODY_BYTES } from '@sedaia/analytics/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { eventSource } from './sites.ts';

const writeDataPoint = vi.fn();
const limit = vi.fn();
const env = {
    ANALYTICS_EVENTS: { writeDataPoint },
    ANALYTICS_RATE_LIMIT: { limit },
} as unknown as Env;

const ORIGIN = 'https://sedaia-designs.org';

function post(
    body: unknown,
    {
        origin = ORIGIN,
        contentType = 'text/plain;charset=UTF-8',
        country,
    }: { origin?: string | null; contentType?: string; country?: string } = {},
) {
    const headers = new Headers({
        'Content-Type': contentType,
        'CF-Connecting-IP': '203.0.113.7',
    });
    if (origin !== null) headers.set('Origin', origin);
    const request = new Request('http://api.test/v2/analytics/events', {
        method: 'POST',
        headers,
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    if (country) Object.defineProperty(request, 'cf', { value: { country } });
    return createApp().request(request, undefined, env);
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    limit.mockResolvedValue({ success: true });
});

describe('POST /v2/analytics/events', () => {
    it('stores each event as a data point and answers 204', async () => {
        const res = await post(
            {
                events: [
                    {
                        name: 'download',
                        path: '/sacr?ref=x',
                        label: 'sacr@1.4.0',
                    },
                    { name: 'video.play', value: 12.5 },
                ],
            },
            { country: 'NL' },
        );

        expect(res.status).toBe(204);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
        expect(limit).toHaveBeenCalledWith({ key: 'analytics:203.0.113.7' });
        expect(writeDataPoint.mock.calls).toEqual([
            [
                {
                    indexes: ['business'],
                    blobs: [
                        'business',
                        'production',
                        'download',
                        '/sacr',
                        'sacr@1.4.0',
                        'NL',
                    ],
                    doubles: [1],
                },
            ],
            [
                {
                    indexes: ['business'],
                    blobs: [
                        'business',
                        'production',
                        'video.play',
                        '',
                        '',
                        'NL',
                    ],
                    doubles: [12.5],
                },
            ],
        ]);
    });

    it('accepts JSON sent as application/json', async () => {
        const res = await post(
            { events: [{ name: 'a' }] },
            { contentType: 'application/json' },
        );
        expect(res.status).toBe(204);
    });

    it('marks preview and local dev events', async () => {
        await post(
            { events: [{ name: 'a' }] },
            { origin: 'https://dev.sakura-sedaia.com' },
        );
        await post(
            { events: [{ name: 'a' }] },
            { origin: 'http://localhost:4321' },
        );
        expect(
            writeDataPoint.mock.calls.map(([point]) => point.blobs.slice(0, 2)),
        ).toEqual([
            ['portfolio', 'preview'],
            ['docs', 'development'],
        ]);
    });

    it.each([null, 'https://evil.example', 'http://sedaia-designs.org'])(
        'refuses the origin %j with 403, before the rate limit',
        async (origin) => {
            const res = await post({ events: [{ name: 'a' }] }, { origin });
            expect(res.status).toBe(403);
            expect(limit).not.toHaveBeenCalled();
            expect(writeDataPoint).not.toHaveBeenCalled();
        },
    );

    it('answers 429 past the rate limit', async () => {
        limit.mockResolvedValue({ success: false });
        const res = await post({ events: [{ name: 'a' }] });
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('60');
        expect(writeDataPoint).not.toHaveBeenCalled();
    });

    it('answers 413 for a body over the limit', async () => {
        const res = await post(
            `{"events":[],"x":"${'a'.repeat(MAX_BODY_BYTES)}"}`,
        );
        expect(res.status).toBe(413);
    });

    it.each([
        ['not JSON', 'nope'],
        ['no events', { events: [] }],
        [
            'too many',
            { events: Array(MAX_BATCH_EVENTS + 1).fill({ name: 'a' }) },
        ],
        ['a bad name', { events: [{ name: 'a' }, { name: 'Bad Name' }] }],
        ['a bad value', { events: [{ name: 'a', value: '1' }] }],
    ])('answers 400 for %s and stores nothing', async (_, body) => {
        const res = await post(body);
        expect(res.status).toBe(400);
        expect(writeDataPoint).not.toHaveBeenCalled();
    });

    it('answers a preflight from an allowed origin', async () => {
        const res = await createApp().request(
            'http://api.test/v2/analytics/events',
            {
                method: 'OPTIONS',
                headers: {
                    Origin: ORIGIN,
                    'Access-Control-Request-Method': 'POST',
                    'Access-Control-Request-Headers': 'content-type',
                },
            },
            env,
        );
        expect(res.status).toBe(204);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
        expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    });
});

describe('eventSource', () => {
    it.each([
        [
            'https://sedaia-designs.org',
            { site: 'business', environment: 'production' },
        ],
        [
            'https://www.sedaia-designs.org',
            { site: 'business', environment: 'production' },
        ],
        [
            'https://admin.sedaia-designs.org',
            { site: 'admin', environment: 'production' },
        ],
        [
            'http://127.0.0.1:3003',
            { site: 'portfolio', environment: 'development' },
        ],
        ['https://sedaia-designs.org:8443', null],
        ['https://sedaia-designs.org/path', null],
        ['http://localhost:9999', null],
        ['null', null],
    ])('%s', (origin, expected) => {
        expect(eventSource(origin)).toEqual(expected);
    });
});
