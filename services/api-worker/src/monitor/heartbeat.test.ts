import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEARTBEAT_TIMEOUT_MS, sendHeartbeat } from './heartbeat.ts';

const env = {
    MONITOR_HEARTBEAT_URL: 'https://monitor.test/heartbeat/api-cron',
    HEARTBEAT_SECRET: 'test-secret',
};

const fetchMock = vi.fn<typeof fetch>();
const logged: unknown[][] = [];

beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
            logged.push(args);
        });
    }
});

afterEach(() => {
    fetchMock.mockReset();
    logged.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('sendHeartbeat', () => {
    it('POSTs to the URL with the bearer secret and logs nothing', async () => {
        fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

        await sendHeartbeat(env);

        expect(fetchMock).toHaveBeenCalledOnce();
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://monitor.test/heartbeat/api-cron');
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).get('Authorization')).toBe(
            'Bearer test-secret',
        );
        expect(init?.redirect).toBe('manual');
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        expect(logged).toEqual([]);
    });

    it.each([302, 401, 429, 500])(
        'only logs an HTTP %i answer',
        async (status) => {
            fetchMock.mockResolvedValue(new Response(null, { status }));

            await expect(sendHeartbeat(env)).resolves.toBeUndefined();

            expect(logged).toEqual([[`The heartbeat got HTTP ${status}`]]);
        },
    );

    it('gives up after 5 seconds and only logs it', async () => {
        expect(HEARTBEAT_TIMEOUT_MS).toBe(5_000);
        // A real timeout signal, shortened so the test doesn't wait 5 s
        const realTimeout = AbortSignal.timeout.bind(AbortSignal);
        const timeout = vi
            .spyOn(AbortSignal, 'timeout')
            .mockImplementation(() => realTimeout(10));
        fetchMock.mockImplementation(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () =>
                        reject(init.signal?.reason as Error),
                    );
                }),
        );

        await expect(sendHeartbeat(env)).resolves.toBeUndefined();

        expect(timeout).toHaveBeenCalledWith(5_000);
        expect(logged).toEqual([['The heartbeat failed', 'TimeoutError']]);
    });

    it('only logs a network error, without the secret it may quote', async () => {
        fetchMock.mockRejectedValue(
            new TypeError('invalid header value "Bearer test-secret"'),
        );

        await expect(sendHeartbeat(env)).resolves.toBeUndefined();

        expect(logged).toEqual([['The heartbeat failed', 'TypeError']]);
    });

    it.each(['HEARTBEAT_SECRET', 'MONITOR_HEARTBEAT_URL'] as const)(
        'sends nothing without %s',
        async (name) => {
            await expect(
                sendHeartbeat({ ...env, [name]: undefined }),
            ).resolves.toBeUndefined();

            expect(fetchMock).not.toHaveBeenCalled();
            expect(logged).toHaveLength(1);
            expect(JSON.stringify(logged)).not.toContain('test-secret');
        },
    );
});
