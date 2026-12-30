import { describe, expect, it } from 'vitest';
import { release } from './fixtures';
import { DEFAULT_RELEASE_SORT, nextReleaseSort, sortReleases } from './sort';

const versions = (list: { displayVersion: string }[]) =>
    list.map((r) => r.displayVersion);

describe('sortReleases', () => {
    const list = [
        release({ version: '7.9.0', publishDate: '2026-03-01' }),
        release({ version: '7.10.0', publishDate: '2026-01-01' }),
        release({ version: '8.0.0', state: 'draft', publishDate: null }),
        release({
            branchKey: 'beta',
            version: '7.10.0',
            publishDate: '2026-01-01',
        }),
    ];

    it('sorts by version, highest first, by default', () => {
        expect(versions(sortReleases(list, DEFAULT_RELEASE_SORT))).toEqual([
            'R8.0.0',
            'R7.10.0',
            'B7.10.0',
            'R7.9.0',
        ]);
    });

    it('sorts by date with drafts as the newest, and ties by version', () => {
        expect(
            versions(sortReleases(list, { column: 'date', direction: 'desc' })),
        ).toEqual(['R8.0.0', 'R7.9.0', 'R7.10.0', 'B7.10.0']);
        expect(
            versions(sortReleases(list, { column: 'date', direction: 'asc' })),
        ).toEqual(['R7.10.0', 'B7.10.0', 'R7.9.0', 'R8.0.0']);
    });

    it('leaves the list it was given alone', () => {
        const copy = [...list];
        sortReleases(list, { column: 'version', direction: 'asc' });
        expect(list).toEqual(copy);
    });
});

describe('nextReleaseSort', () => {
    it('starts another column highest first', () => {
        expect(nextReleaseSort(DEFAULT_RELEASE_SORT, 'date')).toEqual({
            column: 'date',
            direction: 'desc',
        });
    });

    it('flips the sorted column', () => {
        const asc = nextReleaseSort(DEFAULT_RELEASE_SORT, 'version');
        expect(asc).toEqual({ column: 'version', direction: 'asc' });
        expect(nextReleaseSort(asc, 'version')).toEqual(DEFAULT_RELEASE_SORT);
    });
});
