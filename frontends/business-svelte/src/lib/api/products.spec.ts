import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ProductCatalog } from '@sedaia/types/api/v2/responses';
import { getDownloadCatalog } from './products.ts';
import { build, release, sacrCatalog } from './products.fixtures.ts';

const stubCatalog = (body: unknown) =>
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: true, json: async () => body }),
    );

afterEach(() => vi.unstubAllGlobals());

describe('getDownloadCatalog', () => {
    test('maps every branch to a channel, labelled and in catalog order', async () => {
        stubCatalog(sacrCatalog);

        const catalog = await getDownloadCatalog('sakura-character-rig');

        expect(fetch).toHaveBeenCalledWith('/v2/products/sakura-character-rig');
        expect(catalog.channels.map(({ key, label }) => [key, label])).toEqual([
            ['release', 'Stable'],
            ['beta', 'Beta'],
        ]);
        expect(catalog.listings).toEqual(sacrCatalog.listings);
        expect(catalog.targetSoftware).toBe('Blender');
    });

    test('labels an unknown branch with its key', async () => {
        stubCatalog({
            ...sacrCatalog,
            branches: [
                { key: 'nightly', prefix: 'N', description: '', releases: [] },
            ],
        } satisfies ProductCatalog);

        const catalog = await getDownloadCatalog('sakura-character-rig');

        expect(catalog.channels[0].label).toBe('nightly');
    });

    test('links builds through the API by unprefixed version and build key, in order of preference', async () => {
        stubCatalog(sacrCatalog);

        const catalog = await getDownloadCatalog('sakura-character-rig');
        const [newest] = catalog.channels[0].releases;

        expect(newest.builds).toEqual([
            {
                key: 'default',
                label: 'Standard',
                size: '2.0 MiB',
                href: '/v2/products/sakura-character-rig/release/7.4.1/default',
                notes: 'Standard build notes',
            },
            {
                key: 'Lite',
                label: 'Lite',
                size: '1.0 MiB',
                href: '/v2/products/sakura-character-rig/release/7.4.1/Lite',
                notes: null,
            },
        ]);
    });

    test('keeps the catalog order of builds the preference does not rank', async () => {
        stubCatalog({
            ...sacrCatalog,
            branches: [
                {
                    key: 'beta',
                    prefix: 'B',
                    description: '',
                    releases: [
                        release('B', '7.5.0', {
                            builds: [
                                build('RC4', 'RC4', 1),
                                build('Pack', 'Packaged', 1),
                                build('RC1', 'RC1', 1),
                            ],
                        }),
                    ],
                },
            ],
        } satisfies ProductCatalog);

        const catalog = await getDownloadCatalog('sakura-character-rig');

        expect(
            catalog.channels[0].releases[0].builds.map(({ key }) => key),
        ).toEqual(['Pack', 'RC4', 'RC1']);
    });

    test('passes the release fields through, with versions plain or prefixed', async () => {
        stubCatalog(sacrCatalog);

        const plain = await getDownloadCatalog('sakura-character-rig');
        const prefixed = await getDownloadCatalog('sakura-character-rig', {
            prefixedVersions: true,
        });

        expect(plain.channels[0].releases[0]).toMatchObject({
            version: '7.4.1',
            alias: 'R7.4.1',
            date: '2025-12-20',
            requiresVersion: '5.0',
            changelog: expect.stringContaining('## Fixed'),
            notes: '',
            listingVersions: [
                expect.objectContaining({ name: "Sakura's Rig Interfaces" }),
            ],
        });
        expect(prefixed.channels[0].releases[0]).toMatchObject({
            version: 'R7.4.1',
            alias: '7.4.1',
        });
    });

    test('rejects when the API responds with an error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({
                ok: false,
                status: 503,
                json: async () => ({}),
            }),
        );

        await expect(getDownloadCatalog('blender-development')).rejects.toThrow(
            '503',
        );
    });
});
