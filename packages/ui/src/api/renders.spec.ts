import { afterEach, describe, expect, test, vi } from 'vitest';
import {
    getLatestSafeRenders,
    getRenderCatalog,
    groupRendersByYear,
    renderAssetUrl,
    renderImageUrl,
    type RenderCatalogEntry,
} from './renders.ts';

const render = (
    slug: string,
    publishDate: string,
    basePath = `/2026/renders/${slug}/`,
    mature = false,
): RenderCatalogEntry => ({
    id: `id-${slug}`,
    slug,
    tags: [],
    basePath,
    imagePath: `${basePath}${slug}.png`,
    imageWidth: 3840,
    imageHeight: 2160,
    imageAlt: slug,
    description: '',
    displayName: slug,
    publishDate,
    mature,
    originalImage: `${slug}.png`,
    uploadTimestamp: '',
});

afterEach(() => vi.unstubAllGlobals());

describe('getRenderCatalog', () => {
    test('fetches the full catalog with default HTTP caching', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValue({ ok: true, json: async () => [] });
        vi.stubGlobal('fetch', fetch);

        await expect(getRenderCatalog()).resolves.toEqual([]);
        expect(fetch).toHaveBeenCalledWith('/v2/creations/renders');
    });

    test('rejects when the API responds with an error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({ ok: false, status: 503 }),
        );

        await expect(getRenderCatalog()).rejects.toThrow('503');
    });
});

describe('getLatestSafeRenders', () => {
    test('leaves mature renders out and keeps up to n of the rest', async () => {
        const fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => [
                render('a', '2026-05-01'),
                render('b', '2026-04-01', undefined, true),
                render('c', '2026-03-01'),
                render('d', '2026-02-01'),
            ],
        });
        vi.stubGlobal('fetch', fetch);

        const renders = await getLatestSafeRenders(2);

        expect(fetch).toHaveBeenCalledWith('/v2/creations/renders/latest/4');
        expect(renders.map(({ slug }) => slug)).toEqual(['a', 'c']);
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

describe('render asset URLs', () => {
    test('build CDN URLs regardless of surrounding slashes', () => {
        const entry = {
            ...render('a', '2026-01-01', '2026/renders/a'),
            imagePath: '/2026/renders/a/full.png',
        };

        expect(renderAssetUrl(entry, 'thumbnail.webp')).toBe(
            'https://assets.sedaia-designs.org/creations/2026/renders/a/thumbnail.webp',
        );
        expect(renderImageUrl(entry)).toBe(
            'https://assets.sedaia-designs.org/creations/2026/renders/a/full.png',
        );
    });
});
