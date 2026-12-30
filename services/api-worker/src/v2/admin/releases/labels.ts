import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import type { ReleaseState } from './types';

/** Every status label, in alphabetical order, as responses list them. */
export const STATUS_LABELS = [
    'deprecated',
    'latest',
    'lts',
    'recommended',
] as const satisfies readonly ReleaseStatusLabel[];

/**
 * Where each exclusive label may sit on only one release: Latest once per branch, Recommended
 * once per project. Setting one moves it from the release holding it.
 */
export const EXCLUSIVE_LABELS = {
    latest: 'branch',
    recommended: 'project',
} as const satisfies Partial<Record<ReleaseStatusLabel, 'branch' | 'project'>>;

export type ExclusiveLabel = keyof typeof EXCLUSIVE_LABELS;

/** Whether `label` sits on one release at a time. */
export function isExclusive(
    label: ReleaseStatusLabel,
): label is ExclusiveLabel {
    return label in EXCLUSIVE_LABELS;
}

/** The outcome of {@link checkLabels}. */
export type LabelCheck =
    | { ok: true }
    | {
          ok: false;
          reason: 'latest_deprecated' | 'draft' | 'deleting';
          message: string;
      };

/**
 * Checks a release's new set of labels against the rules the table can't enforce: a draft or a
 * release being deleted takes no labels, and Latest and Deprecated can't be on the same release.
 * Taking every label off is always allowed, so a release about to be deleted can be cleared.
 *
 * @param labels The labels the release is to have, without repeats.
 * @param state The release's state.
 */
export function checkLabels(
    labels: readonly ReleaseStatusLabel[],
    state: ReleaseState,
): LabelCheck {
    if (labels.length === 0) return { ok: true };
    if (state === 'draft') {
        return {
            ok: false,
            reason: 'draft',
            message: 'A draft takes no labels. Publish or schedule it first.',
        };
    }
    if (state === 'deleting') {
        return {
            ok: false,
            reason: 'deleting',
            message:
                'This release is scheduled for deletion. Restore it before changing it.',
        };
    }
    if (labels.includes('latest') && labels.includes('deprecated')) {
        return {
            ok: false,
            reason: 'latest_deprecated',
            message: "A release can't be both Latest and Deprecated.",
        };
    }
    return { ok: true };
}

/** Which labels a change adds and removes, each in alphabetical order. */
export function diffLabels(
    current: readonly ReleaseStatusLabel[],
    next: readonly ReleaseStatusLabel[],
): { added: ReleaseStatusLabel[]; removed: ReleaseStatusLabel[] } {
    return {
        added: STATUS_LABELS.filter(
            (label) => next.includes(label) && !current.includes(label),
        ),
        removed: STATUS_LABELS.filter(
            (label) => current.includes(label) && !next.includes(label),
        ),
    };
}
