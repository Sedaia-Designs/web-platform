// The SQL behind /v2/admin/audit.
//
// Every query takes the reader as `$1` (whether they read the whole log) and `$2` (their user
// id), which decide the entries, columns and reviews they get.
import type { Client } from 'pg';
import type {
    AccountRole,
    AuditResult,
    AuditReviewStatus,
} from '@sedaia/types/database';
import { SESSION_ID_SQL } from '../lib/sql';

/** Who is reading the log. Make it from the session, never from the request. */
export interface AuditViewer {
    userId: string;
    /** `true` for sudoers and root, who see everything. */
    full: boolean;
}

/** What `listAuditEntries` narrows the reader's entries by. Unset filters match everything. */
export interface AuditFilters {
    /** Entries this account made or that are about it. */
    userId?: string | undefined;
    /** An action's whole name, or its start when it ends in `.`. */
    action?: string | undefined;
    result?: AuditResult | undefined;
    /** Entries at or after this time. */
    from?: Date | undefined;
    /** Entries before this time. */
    to?: Date | undefined;
    ip?: string | undefined;
    /** The entry's latest visible review, or `'none'` for entries without one. */
    review?: AuditReviewStatus | 'none' | undefined;
    /** Entries with a lower id than this. */
    before?: number | undefined;
}

/** An entry with its accounts and latest visible review. */
export interface AuditEntryRow {
    /** A `bigint`, which pg answers as a string. */
    id: string;
    occurred_at: Date;
    user_id: string | null;
    actor_username: string | null;
    actor_display_name: string | null;
    actor_avatar_key: string | null;
    username: string | null;
    action: string;
    result: AuditResult;
    ip: string | null;
    user_agent: string | null;
    session_id: string | null;
    api_key_id: string | null;
    subject_user_id: string | null;
    subject_username: string | null;
    subject_display_name: string | null;
    details: Record<string, unknown>;
    review: AuditReviewStatus | null;
}

/** A review with its reviewer. */
export interface AuditReviewRow {
    /** A `bigint`, which pg answers as a string. */
    id: string;
    status: AuditReviewStatus;
    note: string | null;
    reviewer_id: string | null;
    reviewer_username: string | null;
    reviewer_display_name: string | null;
    created_at: Date;
}

/**
 * Whether the reader may see the review `r`. A `user` sees reviews only on entries they
 * reported, and never a sudoer's flags.
 */
const VISIBLE_REVIEW = `($1::boolean OR (r.status <> 'flagged' AND EXISTS (
    SELECT 1 FROM admin.audit_reviews own
    WHERE own.entry_id = r.entry_id AND own.status = 'reported' AND own.reviewer_id = $2::uuid)))`;

/**
 * The entries in the reader's scope. A `user` gets the entries they made, and the successful
 * ones about them except `audit.review`, which would show them sudoers' flags and reviews of
 * entries they didn't report. The actor's IP, user agent and session are `null` on those they didn't
 * make. Never match an entry by `username`, which is whatever was typed at sign-in.
 */
const SELECT_ENTRIES = `SELECT a.id, a.occurred_at, a.user_id,
        actor.username AS actor_username,
        actor.display_name AS actor_display_name,
        actor.avatar_key AS actor_avatar_key,
        a.username, a.action, a.result,
        CASE WHEN $1::boolean OR a.user_id = $2::uuid THEN a.ip END AS ip,
        CASE WHEN $1::boolean OR a.user_id = $2::uuid THEN a.user_agent END AS user_agent,
        CASE WHEN $1::boolean OR a.user_id = $2::uuid THEN a.session_id END AS session_id,
        a.api_key_id, a.subject_user_id,
        subject.username AS subject_username,
        subject.display_name AS subject_display_name,
        a.details, latest.status AS review
    FROM admin.audit_log a
    LEFT JOIN admin.users actor ON actor.id = a.user_id
    LEFT JOIN admin.users subject ON subject.id = a.subject_user_id
    LEFT JOIN LATERAL (
        SELECT r.status
        FROM admin.audit_reviews r
        WHERE r.entry_id = a.id AND ${VISIBLE_REVIEW}
        ORDER BY r.id DESC
        LIMIT 1
    ) latest ON true
    WHERE ($1::boolean OR a.user_id = $2::uuid
        OR (a.subject_user_id = $2::uuid AND a.result = 'success'
            AND a.action <> 'audit.review'))`;

/** Up to `limit` of the reader's entries that match every filter, newest first. */
export async function listAuditEntries(
    db: Client,
    viewer: AuditViewer,
    filters: AuditFilters,
    limit: number,
): Promise<AuditEntryRow[]> {
    const values: unknown[] = [viewer.full, viewer.userId];
    /** Adds a value and answers its placeholder. */
    const param = (value: unknown) => `$${values.push(value)}`;
    const where: string[] = [];

    const { userId, action, result, from, to, ip, review, before } = filters;
    if (userId !== undefined) {
        const id = `${param(userId)}::uuid`;
        where.push(`(a.user_id = ${id} OR a.subject_user_id = ${id})`);
    }
    if (action !== undefined) {
        // Not LIKE, in which the `_` of a name such as `api_key.` is a wildcard
        where.push(
            action.endsWith('.')
                ? `starts_with(a.action, ${param(action)})`
                : `a.action = ${param(action)}`,
        );
    }
    if (result !== undefined) where.push(`a.result = ${param(result)}`);
    if (from !== undefined) where.push(`a.occurred_at >= ${param(from)}`);
    if (to !== undefined) where.push(`a.occurred_at < ${param(to)}`);
    if (ip !== undefined) where.push(`a.ip = ${param(ip)}::inet`);
    if (review === 'none') where.push('latest.status IS NULL');
    else if (review !== undefined) {
        where.push(
            `latest.status = ${param(review)}::admin.audit_review_status`,
        );
    }
    if (before !== undefined) where.push(`a.id < ${param(before)}::bigint`);

    const { rows } = await db.query<AuditEntryRow>({
        text: `${SELECT_ENTRIES}
            ${where.map((condition) => `AND ${condition}`).join('\n')}
            ORDER BY a.id DESC
            LIMIT ${param(limit)}`,
        values,
    });
    return rows;
}

/** One entry, or `null` when there is none with that id in the reader's scope. */
export async function getAuditEntry(
    db: Client,
    viewer: AuditViewer,
    entryId: number,
): Promise<AuditEntryRow | null> {
    const { rows } = await db.query<AuditEntryRow>({
        text: `${SELECT_ENTRIES} AND a.id = $3::bigint`,
        values: [viewer.full, viewer.userId, entryId],
    });
    return rows[0] ?? null;
}

/**
 * The entry's reviews that the reader may see, oldest first. It doesn't check the entry's
 * scope, so call it only for an entry `getAuditEntry` answered.
 */
export async function listAuditReviews(
    db: Client,
    viewer: AuditViewer,
    entryId: number,
): Promise<AuditReviewRow[]> {
    const { rows } = await db.query<AuditReviewRow>({
        text: `SELECT r.id, r.status, r.note, r.reviewer_id,
                      u.username AS reviewer_username,
                      u.display_name AS reviewer_display_name,
                      r.created_at
               FROM admin.audit_reviews r
               LEFT JOIN admin.users u ON u.id = r.reviewer_id
               WHERE r.entry_id = $3::bigint AND ${VISIBLE_REVIEW}
               ORDER BY r.id`,
        values: [viewer.full, viewer.userId, entryId],
    });
    return rows;
}

// region Actions
/** The partial unique index that allows one `reported` review per entry. */
export const ONE_REPORT_CONSTRAINT = 'audit_reviews_one_report';

/** Whether anyone has reported the entry. */
export async function hasAuditReport(
    db: Client,
    entryId: number,
): Promise<boolean> {
    const { rows } = await db.query<{ reported: boolean }>({
        text: `SELECT EXISTS (
                   SELECT 1 FROM admin.audit_reviews
                   WHERE entry_id = $1::bigint AND status = 'reported'
               ) AS reported`,
        values: [entryId],
    });
    return rows[0]!.reported;
}

/** A review to store. */
export interface NewAuditReview {
    entryId: number;
    status: AuditReviewStatus;
    note: string | null;
    reviewerId: string;
}

/**
 * Stores a review and answers it with its reviewer. It checks neither scope nor role.
 *
 * @throws A unique violation on {@link ONE_REPORT_CONSTRAINT} for an entry's second report.
 */
export async function insertAuditReview(
    db: Client,
    review: NewAuditReview,
): Promise<AuditReviewRow> {
    const { rows } = await db.query<AuditReviewRow>({
        text: `WITH r AS (
                   INSERT INTO admin.audit_reviews (entry_id, status, note, reviewer_id)
                   VALUES ($1::bigint, $2::admin.audit_review_status, $3, $4::uuid)
                   RETURNING id, status, note, reviewer_id, created_at
               )
               SELECT r.id, r.status, r.note, r.reviewer_id,
                      u.username AS reviewer_username,
                      u.display_name AS reviewer_display_name,
                      r.created_at
               FROM r
               LEFT JOIN admin.users u ON u.id = r.reviewer_id`,
        values: [review.entryId, review.status, review.note, review.reviewerId],
    });
    return rows[0]!;
}

/** Who is told of a report. */
export interface ReviewRecipient {
    username: string;
    email: string;
}

/** The sudoers and root that aren't disabled and have an email address. */
export async function listReviewRecipients(
    db: Client,
): Promise<ReviewRecipient[]> {
    const { rows } = await db.query<ReviewRecipient>({
        text: `SELECT username, email FROM admin.users
               WHERE role IN ('sudoer', 'root')
                 AND disabled_at IS NULL
                 AND email IS NOT NULL
               ORDER BY username`,
    });
    return rows;
}

/** A live session found by its public id. */
export interface LiveSessionRow {
    token_hash: Uint8Array;
    /** Whether it is the session of `currentTokenHash`. */
    current: boolean;
    /** The role of the session's account. */
    role: AccountRole;
}

/**
 * The account's session with that public id, in any stage, that isn't revoked or past its
 * absolute or idle expiry. `null` when there is none, which includes a session that has moved
 * to a new token since the id was recorded.
 */
export async function findLiveSession(
    db: Client,
    userId: string,
    sessionId: string,
    idleMinutes: number,
    currentTokenHash: Uint8Array,
): Promise<LiveSessionRow | null> {
    const { rows } = await db.query<LiveSessionRow>({
        text: `SELECT s.token_hash, s.token_hash = $4 AS current, u.role
               FROM admin.sessions s
               JOIN admin.users u ON u.id = s.user_id
               WHERE s.user_id = $1
                 AND ${SESSION_ID_SQL} = $2
                 AND s.revoked_at IS NULL
                 AND s.absolute_expires_at > now()
                 AND s.last_activity_at > now() - make_interval(mins => $3)`,
        values: [userId, sessionId, idleMinutes, currentTokenHash],
    });
    return rows[0] ?? null;
}

/** Revokes a session. `false` when it was already revoked, so only one caller revokes it. */
export async function revokeLiveSession(
    db: Client,
    tokenHash: Uint8Array,
): Promise<boolean> {
    const result = await db.query({
        text: `UPDATE admin.sessions SET revoked_at = now()
               WHERE token_hash = $1 AND revoked_at IS NULL`,
        values: [tokenHash],
    });
    return result.rowCount === 1;
}
// endregion

/**
 * Deletes up to `batchSize` audit entries over a year old, oldest first, with their reviews,
 * through `admin.prune_audit_log`, the one way the API role can delete from the log.
 *
 * @return How many entries it deleted.
 */
export async function pruneAuditLog(
    db: Client,
    batchSize: number,
): Promise<number> {
    const { rows } = await db.query<{ deleted: number }>({
        text: 'SELECT admin.prune_audit_log($1) AS deleted',
        values: [batchSize],
    });
    return rows[0]!.deleted;
}
