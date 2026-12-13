import { describe, expect, it } from 'vitest';
import { branch, release } from './fixtures';
import {
    countReleaseFilters,
    groupByBranch,
    matchesReleaseFilters,
    NO_RELEASE_FILTERS,
} from './filters';

describe('matchesReleaseFilters', () => {
    const beta = release({
        branchKey: 'beta',
        version: '7.5.0-rc.1',
        state: 'draft',
    });

    it('matches everything with no filters', () => {
        expect(matchesReleaseFilters(beta, NO_RELEASE_FILTERS)).toBe(true);
    });

    it('filters by branch and state', () => {
        expect(
            matchesReleaseFilters(beta, {
                ...NO_RELEASE_FILTERS,
                branch: 'beta',
            }),
        ).toBe(true);
        expect(
            matchesReleaseFilters(beta, {
                ...NO_RELEASE_FILTERS,
                branch: 'release',
            }),
        ).toBe(false);
        expect(
            matchesReleaseFilters(beta, {
                ...NO_RELEASE_FILTERS,
                state: 'scheduled',
            }),
        ).toBe(false);
    });

    it('searches the displayed version, case ignored', () => {
        expect(
            matchesReleaseFilters(beta, {
                ...NO_RELEASE_FILTERS,
                version: ' b7.5 ',
            }),
        ).toBe(true);
        expect(
            matchesReleaseFilters(beta, {
                ...NO_RELEASE_FILTERS,
                version: 'R7',
            }),
        ).toBe(false);
    });
});

describe('countReleaseFilters', () => {
    it('counts each filter that is on', () => {
        expect(countReleaseFilters(NO_RELEASE_FILTERS)).toBe(0);
        expect(
            countReleaseFilters({
                branch: 'beta',
                state: 'draft',
                version: '  ',
            }),
        ).toBe(2);
    });
});

describe('groupByBranch', () => {
    it("keeps the project's branch order and leaves out empty branches", () => {
        const list = [
            release({ branchKey: 'canary', version: '8.0.0' }),
            release({ version: '7.4.1' }),
            release({ version: '7.4.0' }),
        ];
        const groups = groupByBranch(list, [
            branch('release'),
            branch('beta'),
            branch('canary'),
        ]);
        expect(groups.map((g) => g.branch.key)).toEqual(['release', 'canary']);
        expect(groups[0].releases.map((r) => r.version)).toEqual([
            '7.4.1',
            '7.4.0',
        ]);
    });
});
