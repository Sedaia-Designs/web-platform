import { afterEach, describe, expect, test, vi } from 'vitest';
import {
    getRenderCatalog,
    groupRendersByYear,
    renderAssetPath,
    renderImagePath,
    type RenderCatalogEntry,
} from './renders.ts';

const render = (
    slug: string,
    publishDate: string,
    basePath = `/2026/renders/${slug}/`,
): RenderCatalogEntry => ({
    slug,
    tags: [],
    basePath,
    imagePath: `${basePath}${slug}.png`,
    contentHash: '',
    description: '',
    displayName: slug,
    publishDate,
    originalImage: `${slug}.png`,
    uploadTimestamp: '',
});

afterEach(() => vi.unstubAllGlobals());

describe('getRenderCatalog', () => {
    test('fetches the full catalog without caching', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValue({ ok: true, json: async () => [] });
        vi.stubGlobal('fetch', fetch);

        await expect(getRenderCatalog()).resolves.toEqual([]);
        expect(fetch).toHaveBeenCalledWith('/v1/creations/renders', {
            cache: 'no-store',
        });
    });

    test('rejects when the API responds with an error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({ ok: false, status: 503 }),
        );

        await expect(getRenderCatalog()).rejects.toThrow('503');
    });
});

describe('groupRendersByYear', () => {
    test('orders years and the renders within them newest first', () => {
        const groups = groupRendersByYear([
            render('old', '2025-03-01'),
            render('newest', '2026-10-06'),
            render('middle', '2026-02-14'),
        ]);

        expect(groups.map(({ year }) => year)).toEqual(['2026', '2025']);
        expect(groups[0].renders.map(({ slug }) => slug)).toEqual([
            'newest',
            'middle',
        ]);
    });

    test('puts renders without a parseable date in an Undated group', () => {
        expect(groupRendersByYear([render('x', '')])).toEqual([
            { year: 'Undated', renders: [render('x', '')] },
        ]);
    });
});

describe('render asset paths', () => {
    test('build root-relative CDN paths regardless of surrounding slashes', () => {
        const entry = {
            ...render('a', '2026-01-01', '2026/renders/a'),
            imagePath: '/2026/renders/a/full.png',
        };

        expect(renderAssetPath(entry, 'thumbnail.webp')).toBe(
            '/creations/2026/renders/a/thumbnail.webp',
        );
        expect(renderImagePath(entry)).toBe(
            '/creations/2026/renders/a/full.png',
        );
    });
});
