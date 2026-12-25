// region Imports
import type { Context } from 'hono';
import { z } from 'zod';
import type {
    AdminAuditEntry,
    AdminAuditEntryResponse,
    AdminAuditListResponse,
    AdminAuditReview,
} from '@sedaia/types/api/v2/responses';
import type { AppEnv } from '~/env';
import { createRouter } from '~/lib/router.ts';
import { avatarUrl, requireSession, useAdminDatabase } from '~/v2/admin/lib';
import { refuse } from '../account/shared';
import { parse } from '../releases/request';
import {
    getAuditEntry,
    listAuditEntries,
    listAuditReviews,
    type AuditEntryRow,
    type AuditReviewRow,
    type AuditViewer,
} from './sql';
// endregion

/**
 * The audit log under `/v2/admin/audit`, read only, for every signed-in account. Sudoers and
 * root see every entry. A `user` sees the entries they made and the successful ones about
 * them, without the actor's IP, user agent or session on those someone else made. Reads
 * aren't audited.
 *
 * - `GET /`: {@link AdminAuditListResponse}, newest first. Filters: `user` (a uuid; entries
 *   by or about that account; sudoers only), `action` (a name, or a `prefix.`), `result`,
 *   `from` and `to` (ISO times; `to` is exclusive), `ip` (sudoers only), `review` (`none` or
 *   a status). Paged with `before` (an entry id) and `limit` (1 to 100, default 50). 400 for
 *   an invalid or unknown filter
 * - `GET /{id}`: {@link AdminAuditEntryResponse}. 404 for an entry out of the reader's scope,
 *   the same as for a missing one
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
