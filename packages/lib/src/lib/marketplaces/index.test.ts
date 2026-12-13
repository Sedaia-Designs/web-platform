import { describe, expect, test } from 'vitest';
import {
    isMarketplacePlatform,
    listingIdentity,
    listingPageUrl,
    listingState,
    marketplaceEmbedOrigins,
    marketplacePlatforms,
    marketplacePlatformSummaries,
    parseListingFields,
} from './index.js';

describe('marketplace registry', () => {
    test('keys each platform by its own key', () => {
        for (const [key, platform] of Object.entries(marketplacePlatforms)) {
            expect(platform.key).toBe(key);
            expect(platform.domain).toMatch(/^https:\/\/[^/]+\/$/);
            expect(Object.keys(platform.fieldSpecs).sort()).toEqual(
                Object.keys(platform.fields.shape).sort(),
            );
        }
    });

    test('knows its platforms only', () => {
        expect(isMarketplacePlatform('blender-extensions')).toBe(true);
        expect(isMarketplacePlatform('toString')).toBe(false);
        expect(isMarketplacePlatform('modrinth')).toBe(false);
    });

    test('lists the platforms for the panel', () => {
        expect(
            marketplacePlatformSummaries().map(({ key, name }) => [key, name]),
        ).toEqual([
            ['jetbrains-marketplace', 'JetBrains Marketplace'],
            ['blender-extensions', 'Blender Extensions'],
        ]);
    });

    test('collects the embed origins for the CSP', () => {
        expect(marketplaceEmbedOrigins()).toEqual([
            'https://plugins.jetbrains.com',
        ]);
    });
});

describe('parseListingFields', () => {
    test('parses fields for their platform', () => {
        const result = parseListingFields('jetbrains-marketplace', {
            pluginId: '33424',
            channels: { beta: 'dev' },
        });
        expect(result).toEqual({
            success: true,
            listing: {
                platform: 'jetbrains-marketplace',
                fields: { pluginId: '33424', channels: { beta: 'dev' } },
            },
        });
        if (result.success)
            expect(listingIdentity(result.listing)).toBe('33424');
    });

    test('refuses an unknown platform', () => {
        expect(parseListingFields('modrinth', {})).toMatchObject({
            success: false,
            error: 'unknown_platform',
        });
    });

    test('refuses fields of another platform', () => {
        const result = parseListingFields('blender-extensions', {
            pluginId: '33424',
        });
        expect(result).toMatchObject({
            success: false,
            error: 'invalid_fields',
        });
        if (!result.success) expect(result.issues.length).toBeGreaterThan(0);
    });
});

describe('listing helpers', () => {
    test('have no state before the first sync', () => {
        const listing = {
            platform: 'blender-extensions',
            fields: { extensionId: 'Sakura_Rig_GUI' },
            snapshot: null,
        } as const;
        expect(listingState(listing)).toBeNull();
        expect(listingPageUrl(listing)).toBe('https://extensions.blender.org/');
        expect(listingIdentity(listing)).toBe('Sakura_Rig_GUI');
    });
});
