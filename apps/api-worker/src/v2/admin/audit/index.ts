// region Imports
import type { Context } from 'hono';
import { z } from 'zod';
import type {
    AdminAuditEntry,
    AdminAuditEntryResponse,
    AdminAuditListResponse,
    AdminAuditReview,
    AdminAuditReviewResponse,
} from '@sedaia/types/api/v2/responses';
import type { AppEnv } from '~/env';
import { createRouter } from '~/lib/router.ts';
import { waitUntil } from '~/lib/database';
import {
    adminAuthRateLimit,
    type Audit,
    auditEntryLink,
    avatarUrl,
    entryReportedEmail,
    InvalidAttempt,
    requireElevated,
    requireRole,
    requireSession,
    sendAccountEmail,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
    AUDIT_BODY_MAX_BYTES,
    AUDIT_NOTE_MAX_LENGTH,
    IDLE_TIMEOUT_MINUTES,
} from '~/v2/admin/constants.ts';
import { auditAccount, limitBody, refuse } from '../account/shared';
import { parse } from '../releases/request';
import {
    findLiveSession,
    getAuditEntry,
    hasAuditReport,
    insertAuditReview,
    listAuditEntries,
    listAuditReviews,
    listReviewRecipients,
    ONE_REPORT_CONSTRAINT,
    revokeLiveSession,
    type AuditEntryRow,
    type AuditReviewRow,
    type AuditViewer,
} from './sql';
// endregion

/**
 * The audit log under `/v2/admin/audit`, for every signed-in account. Entries never change;
 * acting on one adds a review. Sudoers and root see every entry. A `user` sees the entries
 * they made and the successful ones about them, apart from sudoers' `audit.review` entries,
 * without the actor's IP, user agent or session on those someone else made. Reads aren't
 * audited.
 *
 * - `GET /`: {@link AdminAuditListResponse}, newest first. Filters: `user` (a uuid; entries
 *   by or about that account; sudoers only), `action` (a name, or a `prefix.`), `result`,
 *   `from` and `to` (ISO times; `to` is exclusive), `ip` (sudoers only), `review` (`none` or
 *   a status). Paged with `before` (an entry id) and `limit` (1 to 100, default 50). 400 for
 *   an invalid or unknown filter
 * - `GET /{id}`: {@link AdminAuditEntryResponse}. 404 for an entry out of the reader's scope,
 *   the same as for a missing one
 * - `POST /{id}/reviews`: `{ status, note? }`, with a note of up to 1,000 characters. A sudoer
 *   or root may set `flagged`, `acknowledged` or `resolved` on any entry. A `user` may set only
 *   `reported`, only on an entry they made, and an entry is reported once. 201 with
 *   {@link AdminAuditReviewResponse}; 400 for a bad body, 403 for a status or entry the role
 *   may not review, 404 as above, 409 for a second report. A report emails every sudoer and
 *   root after the response
 * - `POST /{id}/revoke-session`: signs out the session that made the entry. Sudoers and root,
 *   with a passkey step-up; only root may sign out a root session. 204; 404 as above, 409 when
 *   the entry has no session, the session has ended or changed token, or it is the caller's own
 */
export const audit = createRouter();

audit.use('*', requireSession());

// region Helpers
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/** A positive integer in decimal, as a number. */
const positiveInteger = z
    .string()
    .regex(/^[1-9][0-9]*$/, 'Expected a positive integer')
    .transform(Number)
    .pipe(z.int());

const time = z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value));

const listQuery = z.strictObject({
    user: z.uuid().optional(),
    // An action as `audit_log.action` allows it, or the start of one, ending in `.`
    action: z
        .string()
        .regex(
            /^([a-z_]+(\.[a-z_]+)+|([a-z_]+\.)+)$/,
            'Expected an action or a prefix ending in "."',
        )
        .optional(),
    result: z.enum(['success', 'failure', 'denied']).optional(),
    from: time.optional(),
    to: time.optional(),
    ip: z.union([z.ipv4(), z.ipv6()]).optional(),
    review: z
        .enum(['none', 'reported', 'flagged', 'acknowledged', 'resolved'])
        .optional(),
    before: positiveInteger.optional(),
    limit: positiveInteger
        .pipe(z.number().max(MAX_LIMIT))
        .default(DEFAULT_LIMIT),
});

const reviewBody = z.strictObject({
    status: z.enum(['reported', 'flagged', 'acknowledged', 'resolved']),
    note: z
        .string()
        .trim()
        .refine(
            (note) => [...note].length <= AUDIT_NOTE_MAX_LENGTH,
            `A note takes up to ${AUDIT_NOTE_MAX_LENGTH} characters`,
        )
        // Postgres refuses it in text
        .refine((note) => !note.includes('\0'), 'A note cannot hold NUL')
        .optional()
        .transform((note) => note || null),
});

/** Whether `error` is the database refusing an entry's second report. */
function isSecondReport(error: unknown): boolean {
    const { code, constraint } = error as {
        code?: unknown;
        constraint?: unknown;
    };
    return code === '23505' && constraint === ONE_REPORT_CONSTRAINT;
}

/**
 * Records `entry`'s account as the audit's subject, unless it is the actor's own or the entry
 * has none.
 */
function setSubject(audit: Audit, actorId: string, entry: AuditEntryRow): void {
    if (entry.user_id !== null && entry.user_id !== actorId) {
        audit.setSubject(entry.user_id);
    }
}

/** The reader, from the session alone. Only the roles named here read the whole log. */
function viewerOf(c: Context<AppEnv>): AuditViewer {
    const { session } = c.get('adminSession')!;
    return {
        userId: session.user_id,
        full: session.role === 'root' || session.role === 'sudoer',
    };
}

/**
 * A row of the log as the API answers it.
 *
 * @param origin The asset CDN's origin, `c.env.ASSETS_ORIGIN`, for the avatar's URL.
 */
function toEntry(row: AuditEntryRow, origin: string): AdminAuditEntry {
    return {
        id: Number(row.id),
        occurredAt: row.occurred_at.toISOString(),
        actor:
            row.user_id === null
                ? null
                : {
                      id: row.user_id,
                      username: row.actor_username!,
                      displayName: row.actor_display_name!,
                      avatarUrl: avatarUrl(origin, row.actor_avatar_key),
                  },
        username: row.username,
        action: row.action,
        result: row.result,
        ip: row.ip,
        userAgent: row.user_agent,
        sessionId: row.session_id,
        apiKeyId: row.api_key_id,
        subject:
            row.subject_user_id === null
                ? null
                : {
                      id: row.subject_user_id,
                      username: row.subject_username!,
                      displayName: row.subject_display_name!,
                  },
        details: row.details,
        review: row.review,
    };
}

/** A review row as the API answers it. */
function toReview(row: AuditReviewRow): AdminAuditReview {
    return {
        id: Number(row.id),
        status: row.status,
        note: row.note,
        reviewer:
            row.reviewer_id === null
                ? null
                : {
                      id: row.reviewer_id,
                      username: row.reviewer_username!,
                      displayName: row.reviewer_display_name!,
                  },
        createdAt: row.created_at.toISOString(),
    };
}
// endregion

// region Read
audit.get('/', async (c) => {
    const viewer = viewerOf(c);
    const query = parse(listQuery, c.req.query());
    if (!query.ok) return refuse(c, query.message, 400);
    const { user, limit, ...filters } = query.data;
    // Refused, not ignored, so an unfiltered answer is never mistaken for a filtered one
    if (!viewer.full && (user !== undefined || filters.ip !== undefined)) {
        return refuse(c, 'The user and ip filters are for sudoers', 400);
    }

    const db = await useAdminDatabase(c);
    // One row more than the page shows whether there is another
    const rows = await listAuditEntries(
        db,
        viewer,
        { ...filters, userId: user },
        limit + 1,
    );
    const entries = rows
        .slice(0, limit)
        .map((row) => toEntry(row, c.env.ASSETS_ORIGIN));
    return c.json<AdminAuditListResponse>({
        entries,
        nextBefore: rows.length > limit ? entries.at(-1)!.id : null,
    });
});

audit.get('/:id', async (c) => {
    const viewer = viewerOf(c);
    const id = positiveInteger.safeParse(c.req.param('id'));
    if (!id.success) return refuse(c, 'Not found', 404);

    const db = await useAdminDatabase(c);
    const row = await getAuditEntry(db, viewer, id.data);
    if (row === null) return refuse(c, 'Not found', 404);

    const reviews = await listAuditReviews(db, viewer, id.data);
    return c.json<AdminAuditEntryResponse>({
        entry: toEntry(row, c.env.ASSETS_ORIGIN),
        reviews: reviews.map(toReview),
    });
});
// endregion

// region Review
audit.post(
    '/:id/reviews',
    adminAuthRateLimit,
    limitBody(AUDIT_BODY_MAX_BYTES),
    async (c) => {
        const viewer = viewerOf(c);
        const id = positiveInteger.safeParse(c.req.param('id'));
        const db = await useAdminDatabase(c);
        const audit = await auditAccount(c, 'audit.review');
        if (!id.success) {
            await audit.record('failure', { reason: 'unknown_entry' });
            return refuse(c, 'Not found', 404);
        }
        const entryId = id.data;

        const body = parse(reviewBody, await c.req.json().catch(() => null));
        if (!body.ok) return refuse(c, body.message, 400);
        const { status, note } = body.data;

        const entry = await getAuditEntry(db, viewer, entryId);
        if (entry === null) {
            await audit.record('failure', {
                reason: 'unknown_entry',
                entryId,
            });
            return refuse(c, 'Not found', 404);
        }
        setSubject(audit, viewer.userId, entry);

        // Reporting is for the entry's own account, and the other states for sudoers
        const forbidden =
            (status === 'reported') === viewer.full
                ? 'status_not_allowed'
                : !viewer.full && entry.user_id !== viewer.userId
                  ? 'not_own_entry'
                  : null;
        if (forbidden !== null) {
            return audit.fail(
                'denied',
                new InvalidAttempt(c, 'Forbidden', 403),
                { reason: forbidden, entryId },
            );
        }

        const alreadyReported = async () => {
            await audit.record('failure', {
                reason: 'already_reported',
                entryId,
            });
            return refuse(c, 'This entry is already reported', 409);
        };
        const reported = status === 'reported';
        if (reported && (await hasAuditReport(db, entryId))) {
            return alreadyReported();
        }
        // The link can throw, so it is built before anything is written
        const link = reported ? auditEntryLink(c.env, entryId) : null;

        let review: AuditReviewRow;
        try {
            review = await transaction(db, async () => {
                const row = await insertAuditReview(db, {
                    entryId,
                    status,
                    note,
                    reviewerId: viewer.userId,
                });
                await audit.success({
                    entryId,
                    reviewId: Number(row.id),
                    status,
                });
                return row;
            });
        } catch (error) {
            // Another report committed between the check and this insert
            if (!isSecondReport(error)) throw error;
            return alreadyReported();
        }

        if (link !== null) await notifyReviewers(c, entry, link);
        return c.json<AdminAuditReviewResponse>(
            { review: toReview(review) },
            201,
        );
    },
);

/**
 * Emails every sudoer and root that `entry` was reported, after the response. The report has
 * committed, so a failure here is logged and never fails the request.
 */
async function notifyReviewers(
    c: Context<AppEnv>,
    entry: AuditEntryRow,
    link: string,
): Promise<void> {
    try {
        // Read now, as the database client closes after the response
        const recipients = await listReviewRecipients(
            await useAdminDatabase(c),
        );
        const message = entryReportedEmail({
            action: entry.action,
            at: entry.occurred_at,
            link,
        });
        waitUntil(
            c,
            Promise.all(
                recipients.map(({ email }) =>
                    sendAccountEmail(c.env, email, 'entry-reported', message),
                ),
            ),
        );
    } catch (error) {
        console.error('Could not notify the reviewers of a report', error);
    }
}
// endregion

// region Revoke Session
audit.post(
    '/:id/revoke-session',
    adminAuthRateLimit,
    requireRole('sudoer'),
    requireElevated(),
    async (c) => {
        const { session, hash } = c.get('adminSession')!;
        const viewer = viewerOf(c);
        const id = positiveInteger.safeParse(c.req.param('id'));
        const db = await useAdminDatabase(c);
        const audit = await auditAccount(c, 'audit.revoke_session');
        if (!id.success) {
            await audit.record('failure', { reason: 'unknown_entry' });
            return refuse(c, 'Not found', 404);
        }
        const entryId = id.data;

        /** Records why nothing was signed out and answers 404 or 409. */
        const refused = async (
            reason: string,
            error: string,
            status: 404 | 409 = 409,
        ) => {
            await audit.record('failure', { reason, entryId });
            return refuse(c, error, status);
        };
        const ended = () =>
            refused('session_ended', 'That session has ended or changed token');

        const entry = await getAuditEntry(db, viewer, entryId);
        if (entry === null) {
            return refused('unknown_entry', 'Not found', 404);
        }
        setSubject(audit, session.user_id, entry);
        const { user_id: userId, session_id: sessionId } = entry;
        if (userId === null || sessionId === null) {
            return refused('no_session', 'This entry has no session');
        }

        const live = await findLiveSession(
            db,
            userId,
            sessionId,
            IDLE_TIMEOUT_MINUTES,
            hash,
        );
        if (live === null) return ended();
        if (live.current) {
            return refused(
                'current_session',
                'This is your own session; log out to end it',
            );
        }
        if (live.role === 'root' && session.role !== 'root') {
            return audit.fail(
                'denied',
                new InvalidAttempt(c, 'Forbidden', 403),
                { reason: 'root_target', entryId },
            );
        }

        const revoked = await transaction(db, async () => {
            const done = await revokeLiveSession(db, live.token_hash);
            if (done) await audit.success({ entryId, sessionId });
            return done;
        });
        if (!revoked) return ended();
        return c.body(null, 204);
    },
);
// endregion
