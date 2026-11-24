/** Allowed values of `admin.audit_log.result`. */
export type AuditResult = 'success' | 'failure' | 'denied';

/** One `admin.audit_log` row, as `writeAudit` inserts it. */
export interface AuditEntry {
    userId: string | null;
    username: string | null;
    /** Dotted lowercase name such as `auth.login`; the table rejects anything else. */
    action: string;
    result: AuditResult;
    ip: string | null;
    userAgent: string | null;
    details?: Record<string, unknown>;
}
