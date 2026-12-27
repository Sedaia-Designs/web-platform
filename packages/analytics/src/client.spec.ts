import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beaconTransport, createAnalytics, type Transport } from './client.js';
import { EVENTS_PATH, MAX_BATCH_EVENTS } from './protocol.js';

const API = 'https://api.example.test/';
const URL = `https://api.example.test${EVENTS_PATH}`;

function recorder() {
    const sends: { url: string; events: unknown[]; unloading: boolean }[] = [];
    const transport = vi.fn<Transport>((url, body, { unloading }) => {
        sends.push({ url, events: JSON.parse(body).events, unloading });
        return true;
    });
    return { sends, transport };
}

function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => state,
    });
}

beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/products/sacr?utm=x');
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setVisibility('visible');
});

describe('createAnalytics', () => {
    it('batches events and sends them after the flush interval', async () => {
        const { sends, transport } = recorder();
        const analytics = createAnalytics({
            api: API,
            transport,
            flushInterval: 1000,
        });

        analytics.track('download', { label: 'sacr@1.4.0' });
        analytics.track('click', { path: '/elsewhere', value: 3 });
        expect(transport).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1000);
        expect(sends).toEqual([
            {
                url: URL,
                unloading: false,
                events: [
                    {
                        name: 'download',
                        path: '/products/sacr',
                        label: 'sacr@1.4.0',
                    },
                    { name: 'click', path: '/elsewhere', value: 3 },
                ],
            },
        ]);
        analytics.destroy();
    });

    it('sends at once when a batch fills, and splits big queues', async () => {
        const { sends, transport } = recorder();
        const analytics = createAnalytics({
            api: API,
            transport,
            batchSize: 2,
        });

        analytics.track('a');
        analytics.track('b');
        expect(sends).toHaveLength(1);

        for (const name of ['c', 'd', 'e']) analytics.track(name);
        await analytics.flush();
        expect(sends.map((send) => send.events.length)).toEqual([2, 2, 1]);
        analytics.destroy();
    });

    it('never sends more than the protocol allows per request', async () => {
        const { sends, transport } = recorder();
        const analytics = createAnalytics({
            api: API,
            transport,
            batchSize: 500,
        });
        for (let i = 0; i < MAX_BATCH_EVENTS + 1; i++) analytics.track('a');
        await analytics.flush();
        expect(sends.map((send) => send.events.length)).toEqual([
            MAX_BATCH_EVENTS,
            1,
        ]);
        analytics.destroy();
    });

    it('flushes as unloading when the page is hidden', async () => {
        const { sends, transport } = recorder();
        const analytics = createAnalytics({ api: API, transport });

        analytics.track('a');
        setVisibility('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.runAllTimersAsync();

        expect(sends).toEqual([
            {
                url: URL,
                unloading: true,
                events: [{ name: 'a', path: '/products/sacr' }],
            },
        ]);
        analytics.destroy();
    });

    it('drops invalid events and reports them', async () => {
        const { transport } = recorder();
        const onError = vi.fn();
        const analytics = createAnalytics({ api: API, transport, onError });

        analytics.track('Not Valid');
        await analytics.flush();

        expect(transport).not.toHaveBeenCalled();
        expect(onError).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('invalid'),
            }),
        );
        analytics.destroy();
    });

    it('swallows transport failures and reports them', async () => {
        const onError = vi.fn();
        const analytics = createAnalytics({
            api: API,
            transport: () => {
                throw new Error('offline');
            },
            onError,
        });
        analytics.track('a');
        await expect(analytics.flush()).resolves.toBeUndefined();
        expect(onError).toHaveBeenCalledWith(new Error('offline'));
        analytics.destroy();
    });

    it('is a no-op when disabled or when the browser sends GPC', async () => {
        const { transport } = recorder();
        expect(
            createAnalytics({ api: API, transport, enabled: false }).enabled,
        ).toBe(false);

        vi.stubGlobal('navigator', { globalPrivacyControl: true });
        const analytics = createAnalytics({ api: API, transport });
        expect(analytics.enabled).toBe(false);
        analytics.track('a');
        await analytics.flush();
        expect(transport).not.toHaveBeenCalled();

        expect(
            createAnalytics({
                api: API,
                transport,
                respectPrivacySignals: false,
            }).enabled,
        ).toBe(true);
    });

    it('stops tracking once destroyed, sending what was queued', async () => {
        const { sends, transport } = recorder();
        const analytics = createAnalytics({ api: API, transport });
        analytics.track('a');
        analytics.destroy();
        analytics.track('b');
        await vi.runAllTimersAsync();
        expect(sends).toEqual([
            {
                url: URL,
                unloading: true,
                events: [{ name: 'a', path: '/products/sacr' }],
            },
        ]);
    });
});

describe('beaconTransport', () => {
    it('uses sendBeacon while unloading', async () => {
        const sendBeacon = vi.fn(() => true);
        vi.stubGlobal('navigator', { sendBeacon });
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);

        await expect(
            beaconTransport(URL, '{}', { unloading: true }),
        ).resolves.toBe(true);
        expect(sendBeacon).toHaveBeenCalledWith(URL, expect.any(Blob));
        expect(fetch).not.toHaveBeenCalled();
    });

    it('falls back to a keepalive text/plain fetch without cookies', async () => {
        vi.stubGlobal('navigator', { sendBeacon: () => false });
        const fetch = vi.fn(async () => new Response(null, { status: 204 }));
        vi.stubGlobal('fetch', fetch);

        await expect(
            beaconTransport(URL, '{"events":[]}', { unloading: true }),
        ).resolves.toBe(true);
        expect(fetch).toHaveBeenCalledWith(URL, {
            method: 'POST',
            body: '{"events":[]}',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            credentials: 'omit',
            keepalive: true,
        });
    });

    it('answers false for a refused request', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(null, { status: 400 })),
        );
        await expect(
            beaconTransport(URL, '{}', { unloading: false }),
        ).resolves.toBe(false);
    });
});
