// Specs for the Blender Extensions sync: one fetch of the whole listing for every listing, and
// how a missing extension, an outage and an odd row are reported.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { marketplaceFixture, mockPlatformFetch } from '~/test/marketplaces.ts';
import { syncBlenderListings } from './blender';

const API = 'https://extensions.blender.org/api/v1/extensions/';
const listing = marketplaceFixture<{ blocklist: unknown[]; data: unknown[] }>(
    'blender-extensions',
);

const RIG = { id: 'rig', fields: { extensionId: 'Sakura_Rig_GUI' } };

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('syncBlenderListings', () => {
    it('fetches the listing once for every listing', async () => {
        const fetchMock = mockPlatformFetch({ [API]: listing });

        const results = await syncBlenderListings([
            RIG,
            {
                id: 'fdm',
                fields: { extensionId: 'FDMfier', platform: 'linux-x64' },
            },
        ]);

        expect(fetchMock).toHaveBeenCalledOnce();
        expect(
            new Headers(
                (fetchMock.mock.calls[0][1] as RequestInit).headers,
            ).get('User-Agent'),
        ).toBe('sedaia-catalog-sync');
        expect(results.get('rig')).toEqual({
            ok: true,
            pageUrl: 'https://extensions.blender.org/add-ons/sakura-rig-gui/',
            state: 'live',
            snapshot: expect.objectContaining({
                name: "Sakura's Rig Interfaces",
                blocked: false,
                archives: [expect.objectContaining({ version: '3.1.0' })],
            }),
        });
        expect(results.get('fdm')).toMatchObject({
            ok: true,
            snapshot: {
                archives: [
                    expect.objectContaining({ platforms: ['linux-x64'] }),
                ],
            },
        });
    });

    it('makes no request without listings', async () => {
        const fetchMock = mockPlatformFetch({ [API]: listing });

        expect((await syncBlenderListings([])).size).toBe(0);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('is unavailable when the extension is blocked', async () => {
        mockPlatformFetch({
            [API]: { ...listing, blocklist: ['Sakura_Rig_GUI'] },
        });

        expect((await syncBlenderListings([RIG])).get('rig')).toMatchObject({
            ok: true,
            state: 'unavailable',
        });
    });

    it('reports an extension that is not listed, or lacks the OS build, as not found', async () => {
        mockPlatformFetch({ [API]: listing });

        const results = await syncBlenderListings([
            { id: 'gone', fields: { extensionId: 'sakura_rig_gui' } },
            {
                id: 'os',
                fields: { extensionId: 'FDMfier', platform: 'linux-arm64' },
            },
        ]);

        expect(results.get('gone')).toEqual({
            ok: false,
            reason: 'not_found',
            message: "sakura_rig_gui isn't on Blender Extensions",
        });
        expect(results.get('os')).toMatchObject({
            ok: false,
            reason: 'not_found',
            message: 'FDMfier has no linux-arm64 build on Blender Extensions',
        });
    });

    it('treats an empty listing as an outage, not every extension gone', async () => {
        mockPlatformFetch({ [API]: { blocklist: [], data: [] } });

        expect((await syncBlenderListings([RIG])).get('rig')).toMatchObject({
            ok: false,
            reason: 'invalid_response',
        });
    });

    it('fails every listing when the fetch fails', async () => {
        mockPlatformFetch({ [API]: { status: 502 } });

        const results = await syncBlenderListings([
            RIG,
            { id: 'fdm', fields: { extensionId: 'FDMfier' } },
        ]);

        for (const id of ['rig', 'fdm']) {
            expect(results.get(id)).toMatchObject({
                ok: false,
                reason: 'http_error',
            });
        }
    });

    it('fails only the listing whose own row does not parse', async () => {
        mockPlatformFetch({
            [API]: {
                ...listing,
                data: listing.data.map((row) =>
                    (row as { id: string }).id === 'FDMfier'
                        ? { ...(row as object), archive_size: 'big' }
                        : row,
                ),
            },
        });

        const results = await syncBlenderListings([
            RIG,
            { id: 'fdm', fields: { extensionId: 'FDMfier' } },
        ]);

        expect(results.get('rig')).toMatchObject({ ok: true });
        expect(results.get('fdm')).toMatchObject({
            ok: false,
            reason: 'invalid_response',
            message: expect.stringContaining('archive_size'),
        });
    });
});
