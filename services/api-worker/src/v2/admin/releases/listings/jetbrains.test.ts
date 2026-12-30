// Specs for the JetBrains Marketplace sync: what it fetches, the snapshot it builds from the
// saved responses, and how each failure is reported.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { marketplaceFixture, mockPlatformFetch } from '~/test/marketplaces.ts';
import { syncJetBrainsListings } from './jetbrains';

const API = 'https://plugins.jetbrains.com/api/plugins/33424';
const plugin = marketplaceFixture<Record<string, unknown>>(
    'jetbrains-plugin-33424',
);
const channels = marketplaceFixture('jetbrains-channels-33424');
const devUpdates = marketplaceFixture('jetbrains-updates-33424-dev');

const LISTING = {
    id: 'listing-1',
    fields: { pluginId: '33424', channels: { beta: 'dev' } },
    branchKeys: ['beta', 'canary'],
};

function routes(overrides: Record<string, unknown> = {}) {
    return {
        [API]: plugin,
        [`${API}/channels`]: channels,
        [`${API}/updates?channel=dev`]: devUpdates,
        ...overrides,
    };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('syncJetBrainsListings', () => {
    it('builds a pending snapshot for a plugin awaiting approval', async () => {
        const fetchMock = mockPlatformFetch(routes());

        const results = await syncJetBrainsListings([LISTING]);

        expect(results.get('listing-1')).toEqual({
            ok: true,
            pageUrl:
                'https://plugins.jetbrains.com/plugin/33424-blender-development',
            state: 'pending',
            snapshot: expect.objectContaining({
                xmlId: 'com.sakurasedaia.BlenderDevelopment',
                approved: false,
                channels: ['dev'],
                updates: [
                    expect.objectContaining({
                        updateId: 1140410,
                        version: '1.0.0-beta.3',
                        channel: 'dev',
                        branchKey: 'beta',
                    }),
                ],
            }),
        });
        expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
            API,
            `${API}/channels`,
            `${API}/updates?channel=dev`,
        ]);
        for (const [, init] of fetchMock.mock.calls) {
            expect(
                new Headers((init as RequestInit).headers).get('User-Agent'),
            ).toBe('sedaia-catalog-sync');
        }
    });

    it('is live once the plugin is approved', async () => {
        mockPlatformFetch(routes({ [API]: { ...plugin, approve: true } }));

        const results = await syncJetBrainsListings([LISTING]);

        expect(results.get('listing-1')).toMatchObject({
            ok: true,
            state: 'live',
        });
    });

    it('maps the first branch to the default channel when no channels are set', async () => {
        const fetchMock = mockPlatformFetch(
            routes({ [`${API}/updates?channel=`]: [] }),
        );

        const results = await syncJetBrainsListings([
            { ...LISTING, fields: { pluginId: '33424' } },
        ]);

        expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(
            `${API}/updates?channel=`,
        );
        expect(results.get('listing-1')).toMatchObject({
            ok: true,
            state: 'pending',
            snapshot: { updates: [] },
        });
    });

    it('reports a plugin gone from the Marketplace as not found', async () => {
        mockPlatformFetch({});

        const results = await syncJetBrainsListings([LISTING]);

        expect(results.get('listing-1')).toEqual({
            ok: false,
            reason: 'not_found',
            message: `${API} answered 404`,
        });
    });

    it('reports a mapped channel the plugin lacks without fetching its updates', async () => {
        const fetchMock = mockPlatformFetch(
            routes({ [`${API}/channels`]: [] }),
        );

        const results = await syncJetBrainsListings([LISTING]);

        expect(results.get('listing-1')).toMatchObject({
            ok: false,
            reason: 'unknown_channels',
            message: expect.stringContaining('dev'),
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('reports an XML id that disagrees with the plugin', async () => {
        mockPlatformFetch(routes());

        const results = await syncJetBrainsListings([
            {
                ...LISTING,
                fields: { ...LISTING.fields, xmlId: 'com.example.Other' },
            },
        ]);

        expect(results.get('listing-1')).toMatchObject({
            ok: false,
            reason: 'xml_id_mismatch',
        });
    });

    it('reports a response of the wrong shape, a server error and a network failure', async () => {
        mockPlatformFetch(routes({ [API]: { ...plugin, approve: 'yes' } }));
        expect(
            (await syncJetBrainsListings([LISTING])).get('listing-1'),
        ).toMatchObject({
            ok: false,
            reason: 'invalid_response',
            message: expect.stringContaining('approve'),
        });

        mockPlatformFetch(routes({ [API]: { status: 503 } }));
        expect(
            (await syncJetBrainsListings([LISTING])).get('listing-1'),
        ).toMatchObject({ ok: false, reason: 'http_error' });

        vi.stubGlobal(
            'fetch',
            vi.fn().mockRejectedValue(new TypeError('fetch failed')),
        );
        expect(
            (await syncJetBrainsListings([LISTING])).get('listing-1'),
        ).toMatchObject({
            ok: false,
            reason: 'network_error',
            message: expect.stringContaining('fetch failed'),
        });
    });

    it('syncs each listing on its own, so one failure leaves the others', async () => {
        mockPlatformFetch(routes());

        const results = await syncJetBrainsListings([
            LISTING,
            { ...LISTING, id: 'listing-2', fields: { pluginId: '99999' } },
        ]);

        expect(results.get('listing-1')).toMatchObject({ ok: true });
        expect(results.get('listing-2')).toMatchObject({
            ok: false,
            reason: 'not_found',
        });
    });
});
