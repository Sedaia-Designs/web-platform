import type {
    AuditResult,
    AuditReviewStatus,
} from '../../../database/index.js';

/** One audit log entry, as `GET /v2/admin/audit` and `GET /v2/admin/audit/{id}` answer it. */
export interface AdminAuditEntry {
    id: number;
    /** ISO time of the action. */
    occurredAt: string;
    /** The account that acted, or `null` when no known account did. */
    actor: {
        id: string;
        username: string;
        displayName: string;
        /** Public URL of the account's profile picture, or `null` when it has none. */
        avatarUrl: string | null;
    } | null;
    /** The username recorded with the entry, which at sign-in is whatever was typed. */
    username: string | null;
    /** Dotted lowercase name such as `auth.login`. */
    action: string;
    result: AuditResult;
    /** The actor's; `null` to a `user` on an entry someone else made about them. */
    ip: string | null;
    /** The actor's; `null` to a `user` on an entry someone else made about them. */
    userAgent: string | null;
    /** The acting session's public id; `null` to a `user` on an entry someone else made. */
    sessionId: string | null;
    /** The CI API key that acted, when a key and not a person did. */
    apiKeyId: string | null;
    /** The account the action was done to, when that is another account. */
    subject: {
        id: string;
        username: string;
        displayName: string;
    } | null;
    details: Record<string, unknown>;
    /** The status of the latest review the reader may see, or `null` without one. */
    review: AuditReviewStatus | null;
}

/** One review of an audit log entry. */
export interface AdminAuditReview {
    id: number;
    status: AuditReviewStatus;
    note: string | null;
    /** `null` when the reviewer's account is gone. */
    reviewer: {
        id: string;
        username: string;
        displayName: string;
    } | null;
    /** ISO time the review was made. */
    createdAt: string;
}

/** Body of `GET /v2/admin/audit`. */
export interface AdminAuditListResponse {
    /** Newest first. */
    entries: AdminAuditEntry[];
    /** The `before` that gets the next page, or `null` on the last one. */
    nextBefore: number | null;
}

/** Body of `GET /v2/admin/audit/{id}`. */
export interface AdminAuditEntryResponse {
    entry: AdminAuditEntry;
    /** The reviews the reader may see, oldest first. */
    reviews: AdminAuditReview[];
}

/** Body of `POST /v2/admin/audit/{id}/reviews`, answered 201. */
export interface AdminAuditReviewResponse {
    /** The review just made. */
    review: AdminAuditReview;
}
