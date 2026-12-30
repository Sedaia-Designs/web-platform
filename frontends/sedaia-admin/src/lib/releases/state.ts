import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import type { ReleaseState, ReleaseSummary } from '~/types';
import { compareVersions } from './versions';

/** How each lifecycle state reads in the list. */
export const STATE_NAMES: Record<ReleaseState, string> = {
    draft: 'Draft',
    scheduled: 'Scheduled',
    published: 'Published',
    hidden: 'Hidden',
    deleting: 'Deleting',
};

/** How each status label reads on its badge. */
export const LABEL_NAMES: Record<ReleaseStatusLabel, string> = {
    latest: 'Latest',
    recommended: 'Recommended',
    lts: 'LTS',
    deprecated: 'Deprecated',
};

/** What a release row's options menu can do. */
export type ReleaseAction =
    | 'edit'
    | 'view'
    | 'publish'
    | 'unschedule'
    | 'hide'
    | 'unhide'
    | 'restore'
    | 'delete'
    | 'delete-now';

/**
 * A release row's options, by state, as the render list does: Edit · Publish · Delete for a
 * draft, Edit · Unschedule · Delete when scheduled, Edit · Hide (or Unhide) · Delete when live,
 * and View · Restore · Delete now when scheduled for deletion. The editor is read-only for a
 * deleted release, so it opens as View, and Restore goes once its time has passed, since the cron
 * trigger may already be removing it. Someone who doesn't manage the project only gets View,
 * which opens the editor read-only.
 *
 * @param restorable Whether a release scheduled for deletion can still be restored.
 * @param canManage Whether the user manages the release's project.
 */
export function releaseActions(
    state: ReleaseState,
    restorable: boolean,
    canManage = true,
): ReleaseAction[] {
    if (!canManage) return ['view'];
    switch (state) {
        case 'draft':
            return ['edit', 'publish', 'delete'];
        case 'scheduled':
            return ['edit', 'unschedule', 'delete'];
        case 'published':
            return ['edit', 'hide', 'delete'];
        case 'hidden':
            return ['edit', 'unhide', 'delete'];
        case 'deleting':
            return restorable
                ? ['view', 'restore', 'delete-now']
                : ['view', 'delete-now'];
    }
}

/**
 * Whether publishing `release` would make it its branch's highest version: none of the branch's
 * published, hidden or scheduled releases is higher. The publish dialog then checks Latest.
 */
export function isHighestOnBranch(
    release: Pick<ReleaseSummary, 'id' | 'branchKey' | 'version'>,
    releases: readonly ReleaseSummary[],
): boolean {
    return !releases.some(
        (other) =>
            other.id !== release.id &&
            other.branchKey === release.branchKey &&
            (other.state === 'published' ||
                other.state === 'hidden' ||
                other.state === 'scheduled') &&
            compareVersions(other.version, release.version) > 0,
    );
}
