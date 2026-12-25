import type { AuditReviewStatus } from '@sedaia/types/database';

/** The `review` filter's values: a review status, or `none` for entries without one. */
export type AuditReviewFilter = AuditReviewStatus | 'none';

const REVIEW_LABELS: Record<AuditReviewFilter, string> = {
    none: 'Not reviewed',
    reported: 'Reported',
    flagged: 'Flagged',
    acknowledged: 'Acknowledged',
    resolved: 'Resolved',
};

/** The label of a review status, or of the filter's `none`. */
export function reviewLabel(status: AuditReviewFilter): string {
    return REVIEW_LABELS[status];
}
