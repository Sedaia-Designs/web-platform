import type { ReleaseSummary } from '~/types';
import { compareVersions } from './versions';

/** The release list columns that can be sorted by. */
export type ReleaseSortColumn = 'version' | 'date';

export type ReleaseSortDirection = 'asc' | 'desc';

export interface ReleaseSort {
    column: ReleaseSortColumn;
    direction: ReleaseSortDirection;
}

/** The API's own order: highest version first. */
export const DEFAULT_RELEASE_SORT: ReleaseSort = {
    column: 'version',
    direction: 'desc',
};

// Ascending comparisons. A draft has no date and counts as later than any, as in the render list.
const COMPARE: Record<
    ReleaseSortColumn,
    (a: ReleaseSummary, b: ReleaseSummary) => number
> = {
    version: (a, b) => compareVersions(a.version, b.version),
    date: (a, b) => {
        if (a.publishDate === b.publishDate) return 0;
        if (a.publishDate === null) return 1;
        if (b.publishDate === null) return -1;
        // YYYY-MM-DD compares correctly as a string
        return a.publishDate < b.publishDate ? -1 : 1;
    },
};

/**
 * `releases` in `sort` order. Releases on different branches with the same date fall back to
 * version order, in the same direction.
 */
export function sortReleases(
    releases: readonly ReleaseSummary[],
    sort: ReleaseSort,
): ReleaseSummary[] {
    const sign = sort.direction === 'asc' ? 1 : -1;
    const compare = COMPARE[sort.column];
    return releases.toSorted(
        (a, b) => sign * (compare(a, b) || COMPARE.version(a, b)),
    );
}

/**
 * Clicking a header: another column starts highest (or newest) first, and the sorted one flips.
 * The list is always sorted, since releases have a natural order.
 */
export function nextReleaseSort(
    current: ReleaseSort,
    column: ReleaseSortColumn,
): ReleaseSort {
    if (current.column !== column) return { column, direction: 'desc' };
    return {
        column,
        direction: current.direction === 'desc' ? 'asc' : 'desc',
    };
}
