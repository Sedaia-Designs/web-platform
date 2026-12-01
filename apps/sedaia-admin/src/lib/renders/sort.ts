import type { RenderResponse } from '@sedaia/types/api/v2/responses';

/** The render list columns that can be sorted by. */
export type SortColumn = 'name' | 'published' | 'updated';

export type SortDirection = 'asc' | 'desc';

/** `null` keeps the order the API sends: newest publish date first, unpublished on top. */
export type RenderSort = {
    column: SortColumn;
    direction: SortDirection;
} | null;

const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: 'base',
});

// Ascending comparisons. Unpublished renders count as later than any date, matching the API order.
const COMPARE: Record<
    SortColumn,
    (a: RenderResponse, b: RenderResponse) => number
> = {
    name: (a, b) => collator.compare(a.displayName, b.displayName),
    published: (a, b) => {
        if (a.publishDate === b.publishDate) return 0;
        if (a.publishDate === null) return 1;
        if (b.publishDate === null) return -1;
        // YYYY-MM-DD compares correctly as a string
        return a.publishDate < b.publishDate ? -1 : 1;
    },
    updated: (a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt),
};

/** `renders` in `sort` order. The sort is stable, so ties keep their API order. */
export function sortRenders(
    renders: RenderResponse[],
    sort: RenderSort,
): RenderResponse[] {
    if (!sort) return renders;
    const compare = COMPARE[sort.column];
    const sign = sort.direction === 'asc' ? 1 : -1;
    return renders.toSorted((a, b) => sign * compare(a, b));
}

/** Clicking a header works like a spreadsheet: ascending, then descending, then off. */
export function nextSort(current: RenderSort, column: SortColumn): RenderSort {
    if (current?.column !== column) return { column, direction: 'asc' };
    return current.direction === 'asc' ? { column, direction: 'desc' } : null;
}
