import type { ReleaseBranch, ReleaseState, ReleaseSummary } from '~/types';

/** What the release list is narrowed by. An empty string or `any` leaves a filter off. */
export interface ReleaseFilters {
    /** A branch key, or empty for every branch, grouped by branch. */
    branch: string;
    state: ReleaseState | 'any';
    /** Matched against the displayed version (`R7.4.1`), case ignored. */
    version: string;
}

export const NO_RELEASE_FILTERS: ReleaseFilters = {
    branch: '',
    state: 'any',
    version: '',
};

/** Whether `release` passes every filter that is on. */
export function matchesReleaseFilters(
    release: ReleaseSummary,
    filters: ReleaseFilters,
): boolean {
    const search = filters.version.trim().toLowerCase();
    return (
        (filters.branch === '' || release.branchKey === filters.branch) &&
        (filters.state === 'any' || release.state === filters.state) &&
        (search === '' || release.displayVersion.toLowerCase().includes(search))
    );
}

/** How many filters are on. */
export function countReleaseFilters(filters: ReleaseFilters): number {
    return (
        (filters.branch ? 1 : 0) +
        (filters.state !== 'any' ? 1 : 0) +
        (filters.version.trim() ? 1 : 0)
    );
}

/** One branch's run of releases in the list. */
export interface BranchGroup<B extends ReleaseBranch = ReleaseBranch> {
    branch: B;
    releases: ReleaseSummary[];
}

/**
 * `releases` split by branch, in the project's branch order, each keeping its releases' order.
 * Branches without any are left out.
 */
export function groupByBranch<B extends ReleaseBranch>(
    releases: readonly ReleaseSummary[],
    branches: readonly B[],
): BranchGroup<B>[] {
    return branches
        .map((branch) => ({
            branch,
            releases: releases.filter((r) => r.branchKey === branch.key),
        }))
        .filter((group) => group.releases.length > 0);
}
