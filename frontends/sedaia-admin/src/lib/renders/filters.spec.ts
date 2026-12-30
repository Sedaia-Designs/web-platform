import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { describe, expect, it } from 'vitest';
import {
    countActiveFilters,
    matchesFilters,
    matchesName,
    NO_FILTERS,
    type RenderFilters,
} from './filters';

function render(overrides: Partial<RenderResponse> = {}): RenderResponse {
    return {
        id: 'id',
        slug: 'city-at-night',
        displayName: 'City at Night',
        publishDate: '2025-06-15',
        basePath: '/2025/renders/city-at-night/',
        originalImage: 'city-at-night.png',
        description: '',
        imageWidth: 1920,
        imageHeight: 1080,
        imageAlt: null,
        tags: ['city', 'night'],
        uploadTimestamp: '2025-06-15T00:00:00Z',
        updatedAt: '2025-06-15T00:00:00Z',
        variantsUpdatedAt: null,
        hidden: false,
        mature: false,
        deleteAfter: null,
        ...overrides,
    };
}

const filters = (overrides: Partial<RenderFilters>) => ({
    ...NO_FILTERS,
    ...overrides,
});

describe('matchesName', () => {
    it('matches the letters in order, ignoring case and spaces', () => {
        expect(matchesName('City at Night', 'ctynt')).toBe(true);
        expect(matchesName('City at Night', 'CITY night')).toBe(true);
        expect(matchesName('City at Night', 'tyc')).toBe(false);
    });

    it('treats regex characters literally', () => {
        expect(matchesName('a.b', '.')).toBe(true);
        expect(matchesName('ab', '.*')).toBe(false);
    });

    it('matches everything with an empty search', () => {
        expect(matchesName('anything', '  ')).toBe(true);
    });
});

describe('matchesFilters', () => {
    it('matches everything with no filters on', () => {
        expect(matchesFilters(render(), NO_FILTERS)).toBe(true);
    });

    it('requires every filter tag', () => {
        expect(matchesFilters(render(), filters({ tags: ['city'] }))).toBe(
            true,
        );
        expect(
            matchesFilters(render(), filters({ tags: ['city', 'cave'] })),
        ).toBe(false);
    });

    it('filters by status, visibility and mature content', () => {
        const draft = render({ publishDate: null, basePath: null });
        expect(matchesFilters(draft, filters({ published: 'no' }))).toBe(true);
        expect(matchesFilters(draft, filters({ published: 'yes' }))).toBe(
            false,
        );
        expect(
            matchesFilters(render({ hidden: true }), filters({ hidden: 'no' })),
        ).toBe(false);
        expect(
            matchesFilters(
                render({ mature: true }),
                filters({ mature: 'yes' }),
            ),
        ).toBe(true);
    });

    it('keeps publish dates within the inclusive range, and drops unpublished renders', () => {
        const range = filters({
            publishedFrom: '2025-06-15',
            publishedTo: '2025-12-31',
        });
        expect(matchesFilters(render(), range)).toBe(true);
        expect(
            matchesFilters(render({ publishDate: '2025-06-14' }), range),
        ).toBe(false);
        expect(
            matchesFilters(render({ publishDate: '2026-01-01' }), range),
        ).toBe(false);
        expect(matchesFilters(render({ publishDate: null }), range)).toBe(
            false,
        );
    });
});

describe('countActiveFilters', () => {
    it('counts each filter that is on, and each tag', () => {
        expect(countActiveFilters(NO_FILTERS)).toBe(0);
        expect(
            countActiveFilters(
                filters({
                    name: 'city',
                    tags: ['a', 'b'],
                    hidden: 'yes',
                    publishedTo: '2025-01-01',
                }),
            ),
        ).toBe(5);
    });

    it('ignores a name of only whitespace', () => {
        expect(countActiveFilters(filters({ name: '   ' }))).toBe(0);
    });
});
