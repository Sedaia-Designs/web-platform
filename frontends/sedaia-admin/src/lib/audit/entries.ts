import type {
    AdminAuditEntry,
    AdminAuditReview,
} from '@sedaia/types/api/v2/responses';
import type { AccountRole } from '@sedaia/types/database';

/**
 * Whether the role reads the whole log and reviews its entries. The API checks again. Not
 * `canManageUsers` from lib/dashboard, which loads the router.
 */
export function canReviewAudit(role: AccountRole | undefined): boolean {
    return role === 'sudoer' || role === 'root';
}

/**
 * Whether the signed-in account made `entry`. The session has no user id, so the usernames are
 * compared, case ignored.
 */
export function isOwnEntry(
    entry: AdminAuditEntry,
    sessionUsername: string | undefined,
): boolean {
    return (
        entry.actor !== null &&
        entry.actor.username.toLowerCase() === sessionUsername?.toLowerCase()
    );
}

/**
 * Whether to offer "Report": a `user`, on an entry they made that isn't reported yet. An entry
 * is reported once, and a later review takes over `entry.review`, so pass the entry's reviews
 * where they are loaded.
 */
export function canReport(
    entry: AdminAuditEntry,
    sessionUsername: string | undefined,
    role: AccountRole | undefined,
    reviews: readonly AdminAuditReview[] = [],
): boolean {
    return (
        role === 'user' &&
        isOwnEntry(entry, sessionUsername) &&
        entry.review !== 'reported' &&
        !reviews.some((review) => review.status === 'reported')
    );
}

/**
 * The slug of the project whose CI key made `entry`, from the `ci:<slug>/<key name>` username
 * key entries are recorded with, or `undefined` when no key did or the name has another form.
 */
export function ciKeyProject(entry: AdminAuditEntry): string | undefined {
    if (entry.apiKeyId === null) return undefined;
    return /^ci:([a-z0-9_-]+)\/.+$/i.exec(entry.username ?? '')?.[1];
}
