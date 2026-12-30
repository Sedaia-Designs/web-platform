// Specs for syncing listings of any platform: each goes to its platform's sync, and stored data
// the registry refuses fails without a fetch.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { marketplaceFixture, mockPlatformFetch } from '~/test/marketplaces.ts';
import { syncListings } from './sync';

const JETBRAINS = 'https://plugins.jetbrains.com/api/plugins/33424';
const BLENDER = 'https://extensions.blender.org/api/v1/extensions/';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('syncListings', () => {
    it('syncs each listing with its platform', async () => {
        mockPlatformFetch({
            [JETBRAINS]: marketplaceFixture('jetbrains-plugin-33424'),
            [`${JETBRAINS}/channels`]: marketplaceFixture(
                'jetbrains-channels-33424',
            ),
            [`${JETBRAINS}/updates?channel=dev`]: marketplaceFixture(
                'jetbrains-updates-33424-dev',
            ),
            [BLENDER]: marketplaceFixture('blender-extensions'),
        });

        const results = await syncListings([
            {
                id: 'jb',
                platform: 'jetbrains-marketplace',
                fields: { pluginId: '33424', channels: { beta: 'dev' } },
                branchKeys: ['beta', 'canary'],
            },
            {
                id: 'bl',
                platform: 'blender-extensions',
                fields: { extensionId: 'Sakura_Rig_GUI' },
                branchKeys: ['release'],
            },
        ]);

        expect(results.get('jb')).toMatchObject({
            ok: true,
            state: 'pending',
        });
        expect(results.get('bl')).toMatchObject({ ok: true, state: 'live' });
    });

    it('fails a listing of an unknown platform or with invalid fields without fetching', async () => {
        const fetchMock = mockPlatformFetch({});

        const results = await syncListings([
            {
                id: 'gone',
                platform: 'modrinth',
                fields: {},
                branchKeys: [],
            },
            {
                id: 'bad',
                platform: 'jetbrains-marketplace',
                fields: { pluginId: 'abc' },
                branchKeys: [],
            },
        ]);

        expect(results.get('gone')).toMatchObject({
            ok: false,
            reason: 'unknown_platform',
        });
        expect(results.get('bad')).toMatchObject({
            ok: false,
            reason: 'invalid_fields',
            message: expect.stringContaining('pluginId'),
        });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
