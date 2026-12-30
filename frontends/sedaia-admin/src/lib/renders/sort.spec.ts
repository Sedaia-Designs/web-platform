import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { describe, expect, it } from 'vitest';
import { nextSort, sortRenders } from './sort';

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

const ids = (renders: RenderResponse[]) => renders.map((r) => r.id);

describe('sortRenders', () => {
    it('keeps the API order with no sort', () => {
        const renders = [render({ id: 'b' }), render({ id: 'a' })];
        expect(sortRenders(renders, null)).toBe(renders);
    });

    it('sorts names naturally, ignoring case', () => {
        const renders = [
            render({ id: 'r10', displayName: 'Render 10' }),
            render({ id: 'b', displayName: 'beach' }),
            render({ id: 'r2', displayName: 'Render 2' }),
        ];
        expect(
            ids(sortRenders(renders, { column: 'name', direction: 'asc' })),
        ).toEqual(['b', 'r2', 'r10']);
        expect(
            ids(sortRenders(renders, { column: 'name', direction: 'desc' })),
        ).toEqual(['r10', 'r2', 'b']);
    });

    it('puts unpublished renders after every date ascending, and first descending', () => {
        const renders = [
            render({ id: 'new', publishDate: '2025-06-15' }),
            render({ id: 'draft', publishDate: null }),
            render({ id: 'old', publishDate: '2024-01-01' }),
        ];
        expect(
            ids(
                sortRenders(renders, { column: 'published', direction: 'asc' }),
            ),
        ).toEqual(['old', 'new', 'draft']);
        expect(
            ids(
                sortRenders(renders, {
                    column: 'published',
                    direction: 'desc',
                }),
            ),
        ).toEqual(['draft', 'new', 'old']);
    });

    it('sorts by update time', () => {
        const renders = [
            render({ id: 'late', updatedAt: '2025-06-15T12:00:00Z' }),
            render({ id: 'early', updatedAt: '2025-06-15T08:00:00Z' }),
        ];
        expect(
            ids(sortRenders(renders, { column: 'updated', direction: 'asc' })),
        ).toEqual(['early', 'late']);
    });

    it('keeps ties in their API order', () => {
        const renders = [
            render({ id: 'first', displayName: 'Same' }),
            render({ id: 'second', displayName: 'same' }),
        ];
        expect(
            ids(sortRenders(renders, { column: 'name', direction: 'desc' })),
        ).toEqual(['first', 'second']);
    });

    it('leaves the given array alone', () => {
        const renders = [
            render({ id: 'b', displayName: 'B' }),
            render({ id: 'a', displayName: 'A' }),
        ];
        sortRenders(renders, { column: 'name', direction: 'asc' });
        expect(ids(renders)).toEqual(['b', 'a']);
    });
});

describe('nextSort', () => {
    it('cycles a column through ascending, descending, then off', () => {
        const asc = nextSort(null, 'name');
        expect(asc).toEqual({ column: 'name', direction: 'asc' });
        const desc = nextSort(asc, 'name');
        expect(desc).toEqual({ column: 'name', direction: 'desc' });
        expect(nextSort(desc, 'name')).toBeNull();
    });

    it('starts a new column ascending', () => {
        expect(
            nextSort({ column: 'name', direction: 'desc' }, 'updated'),
        ).toEqual({ column: 'updated', direction: 'asc' });
    });
});
