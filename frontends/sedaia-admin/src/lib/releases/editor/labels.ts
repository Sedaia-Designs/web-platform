import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import type { ReleaseSummary } from '~/types';

/** Every status label, in the order the editor's chips show them. */
export const STATUS_LABELS: readonly ReleaseStatusLabel[] = [
    'latest',
    'recommended',
    'lts',
    'deprecated',
];

/**
 * Where an exclusive label sits on only one release: Latest once per branch, Recommended once per
 * project. Turning one on moves it from the release holding it.
 */
export const EXCLUSIVE_LABELS: Partial<
    Record<ReleaseStatusLabel, 'branch' | 'project'>
> = {
    latest: 'branch',
    recommended: 'project',
};

/** Labels a release can't have together, each naming the other. */
const CONFLICTS: Partial<Record<ReleaseStatusLabel, ReleaseStatusLabel>> = {
    latest: 'deprecated',
    deprecated: 'latest',
};

/** Whether two label sets hold the same labels, in any order. */
export function sameLabels(
    a: readonly ReleaseStatusLabel[],
    b: readonly ReleaseStatusLabel[],
): boolean {
    return a.length === b.length && a.every((label) => b.includes(label));
}

/** `labels` with `label` turned on or off, in the chips' order. */
export function toggleLabel(
    labels: readonly ReleaseStatusLabel[],
    label: ReleaseStatusLabel,
    on: boolean,
): ReleaseStatusLabel[] {
    return STATUS_LABELS.filter((l) => (l === label ? on : labels.includes(l)));
}

/**
 * The label already on that keeps `label` from being turned on (Latest and Deprecated can't be
 * together), or `undefined`.
 */
export function conflictingLabel(
    labels: readonly ReleaseStatusLabel[],
    label: ReleaseStatusLabel,
): ReleaseStatusLabel | undefined {
    const other = CONFLICTS[label];
    return other !== undefined && labels.includes(other) ? other : undefined;
}

/**
 * The release an exclusive label would move from if `release` took it: the other release in its
 * scope (its branch for Latest, the project for Recommended) holding it. `undefined` for a label
 * that isn't exclusive, or that nothing else holds.
 *
 * @param releases The project's releases, as the list loads them.
 */
export function labelHolder(
    label: ReleaseStatusLabel,
    release: Pick<ReleaseSummary, 'id' | 'branchKey'>,
    releases: readonly ReleaseSummary[],
): ReleaseSummary | undefined {
    const scope = EXCLUSIVE_LABELS[label];
    if (scope === undefined) return undefined;
    return releases.find(
        (other) =>
            other.id !== release.id &&
            (scope === 'project' || other.branchKey === release.branchKey) &&
            other.labels.includes(label),
    );
}
