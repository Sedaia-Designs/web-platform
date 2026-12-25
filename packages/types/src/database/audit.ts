/** Allowed values of `admin.audit_log.result`. */
export type AuditResult = 'success' | 'failure' | 'denied';

/** Allowed values of `admin.audit_review_status`, an `admin.audit_reviews` row's status. */
export type AuditReviewStatus =
    'reported' | 'flagged' | 'acknowledged' | 'resolved';

/** One `admin.audit_log` row, as `writeAudit` inserts it. */
export interface AuditEntry {
    userId: string | null;
    username: string | null;
    /** Dotted lowercase name such as `auth.login`; the table rejects anything else. */
    action: string;
    result: AuditResult;
    ip: string | null;
    userAgent: string | null;
    /** The CI API key that acted, when a key and not a person did. */
    apiKeyId?: string | null;
    /** The acting session's public id, when a session made the request. */
    sessionId?: string | null;
    /** The account the action was done to, when that is another account. */
    subjectUserId?: string | null;
    details?: Record<string, unknown>;
}
