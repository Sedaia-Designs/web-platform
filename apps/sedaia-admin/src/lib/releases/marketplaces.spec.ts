import { describe, expect, it } from 'vitest';
import type { JetBrainsUpdate } from '@sedaia/types/api/v2/responses';
import type { ReleaseListingDetail } from '~/types';
import { marketplaceVersions } from './marketplaces';

function update(overrides: Partial<JetBrainsUpdate> = {}): JetBrainsUpdate {
    return {
        updateId: 1140410,
        version: '1.0.0-beta.3',
        channel: 'dev',
        branchKey: 'beta',
        date: '2026-08-16',
        since: '261.0',
        until: null,
        sizeBytes: 3671925,
        downloads: 11,
        pageUrl:
            'https://plugins.jetbrains.com/plugin/33424-blender-development/versions/dev/1140410',
        downloadUrl:
            'https://plugins.jetbrains.com/plugin/download?rel=true&updateId=1140410',
        ...overrides,
    };
}

function jetBrains(
    updates: JetBrainsUpdate[],
    overrides: Partial<ReleaseListingDetail> = {},
): ReleaseListingDetail {
    return {
        id: 'listing-jetbrains',
        platform: 'jetbrains-marketplace',
        fields: { pluginId: '33424', channels: { beta: 'dev' } },
        identity: '33424',
        snapshot: {
            pageUrl:
                'https://plugins.jetbrains.com/plugin/33424-blender-development',
            xmlId: 'com.sakurasedaia.BlenderDevelopment',
            name: 'Blender Development',
            approved: true,
            hidden: false,
            blocked: false,
            downloads: 11,
            channels: ['dev'],
            updates,
        },
        pageUrl:
            'https://plugins.jetbrains.com/plugin/33424-blender-development',
        state: 'live',
        syncedAt: '2026-12-13T12:00:00Z',
        syncError: null,
        hidden: false,
        displayOrder: 0,
        updatedAt: '2026-12-13T12:00:00.000Z',
        name: 'JetBrains Marketplace',
        domain: 'https://plugins.jetbrains.com/',
        ...overrides,
    };
}

const beta3 = { branchKey: 'beta', version: '1.0.0-beta.3' };

describe('marketplaceVersions', () => {
    it("finds the release's version on its branch, with the update's page", () => {
        expect(marketplaceVersions([jetBrains([update()])], beta3)).toEqual([
            {
                listingId: 'listing-jetbrains',
                name: 'JetBrains Marketplace',
                pageUrl: update().pageUrl,
                channel: 'dev',
            },
        ]);
    });

    it('needs both the branch and the version to match', () => {
        const listings = [jetBrains([update()])];
        expect(
            marketplaceVersions(listings, {
                ...beta3,
                version: '1.0.0-beta.4',
            }),
        ).toEqual([]);
        expect(
            marketplaceVersions(listings, { ...beta3, branchKey: 'canary' }),
        ).toEqual([]);
    });

    it('finds nothing before the first successful sync', () => {
        expect(
            marketplaceVersions(
                [jetBrains([], { snapshot: null, state: null })],
                beta3,
            ),
        ).toEqual([]);
    });

    it('leaves out a listing the platform no longer offers', () => {
        for (const state of ['unavailable', 'missing'] as const) {
            expect(
                marketplaceVersions([jetBrains([update()], { state })], beta3),
            ).toEqual([]);
        }
    });

    it('keeps the last snapshot of a listing whose sync failed, and of a hidden one', () => {
        expect(
            marketplaceVersions(
                [jetBrains([update()], { state: 'error', hidden: true })],
                beta3,
            ),
        ).toHaveLength(1);
    });

    it('names a platform the registry no longer has by its key', () => {
        expect(
            marketplaceVersions(
                [jetBrains([update()], { name: null })],
                beta3,
            )[0]?.name,
        ).toBe('jetbrains-marketplace');
    });

    it('ignores Blender Extensions listings, whose version is the extension’s own', () => {
        const blender = jetBrains([], {
            id: 'listing-blender',
            platform: 'blender-extensions',
            snapshot: {
                archives: [{ version: '1.0.0-beta.3', platforms: [] }],
            },
        });
        expect(marketplaceVersions([blender], beta3)).toEqual([]);
    });
});
