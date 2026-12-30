import { query } from '@solidjs/router';
import { ApiError, errorMessage, fetchJson, request } from '@sedaia/api';
import type {
    AdminAuditEntryResponse,
    AdminAuditListResponse,
    AdminAuditReviewResponse,
} from '@sedaia/types/api/v2/responses';
import type { AuditReviewStatus } from '@sedaia/types/database';
import { auditSearchParams, type AuditFilters } from '~/lib/audit/filters';
import { adminRoute } from '../routes';
import { guardSession } from '../session';

// Calls to /v2/admin/audit, for every signed-in account; the API scopes what each reads. Show
// failures with `auditErrorMessage`.

/** How many entries a page holds. */
const PAGE_SIZE = 50;

/** `/v2/admin/audit/{id}` followed by `rest`. */
function entryRoute(id: number, rest = ''): string {
    return adminRoute(`/audit/${id}${rest}`);
}

/**
 * GET /v2/admin/audit — a page of entries, newest first. `before` is the previous page's
 * `nextBefore`. Cached per filters and page until revalidated.
 *
 * @throws {ApiError} 400 for a bad filter, or `user` or `ip` from a `user`.
 */
export const listAuditEntries = query(
    (
        filters: AuditFilters,
        before?: number,
    ): Promise<AdminAuditListResponse> => {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(
            auditSearchParams({ filters }),
        )) {
            if (value !== undefined) params.set(key, value);
        }
        if (before !== undefined) params.set('before', String(before));
        params.set('limit', String(PAGE_SIZE));
        return guardSession(
            fetchJson<AdminAuditListResponse>(
                adminRoute(`/audit?${params}`),
                'Could not load the activity',
                { cache: 'no-store' },
            ),
        );
    },
    'listAuditEntries',
);

/**
 * GET /v2/admin/audit/{id} — one entry and the reviews the reader may see. Cached per id.
 *
 * @throws {ApiError} 404 for an entry that is missing or not the reader's to see.
 */
export const getAuditEntry = query(
    (id: number): Promise<AdminAuditEntryResponse> =>
        guardSession(
            fetchJson<AdminAuditEntryResponse>(
                entryRoute(id),
                'Could not load the entry',
                { cache: 'no-store' },
            ),
        ),
    'getAuditEntry',
);

/**
 * POST /v2/admin/audit/{id}/reviews — reviews an entry. Needs no step-up.
 *
 * @throws {ApiError} 400 for a bad note, 403 for a status or entry the role may not review,
 *     404, or 409 for a second report.
 */
export function postAuditReview(
    id: number,
    review: { status: AuditReviewStatus; note?: string },
): Promise<AdminAuditReviewResponse> {
    return guardSession(
        fetchJson<AdminAuditReviewResponse>(
            entryRoute(id, '/reviews'),
            'Could not save the review',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(review),
                cache: 'no-store',
            },
        ),
    );
}

/**
 * POST /v2/admin/audit/{id}/revoke-session — signs out the session that made the entry. For
 * sudoers and root. It needs a passkey step-up, so run it in `withElevation`; failures stay
 * `ApiError`s for that wrapper to read.
 *
 * @throws {ApiError} 403 `Elevation required`, or `Forbidden` for a root session, 404, or 409
 *     when the entry has no session, it has ended or changed token, or it is your own.
 */
export async function revokeAuditSession(id: number): Promise<void> {
    await guardSession(
        request(
            entryRoute(id, '/revoke-session'),
            'Could not sign out the session',
            { method: 'POST', cache: 'no-store' },
        ),
    );
}

/**
 * The message to show for a failed audit call: the API's own `{ error }` when it sent one, such
 * as a 409's reason, except a bare 403 or a 429, which get a plainer one.
 */
export function auditErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
        if (error.status === 429) {
            return 'Too many attempts. Wait a minute, then try again.';
        }
        const body = error.body as { error?: unknown } | undefined;
        if (body?.error === 'Forbidden') {
            return "You aren't allowed to do that.";
        }
        if (typeof body?.error === 'string') {
            return body.error.endsWith('.') ? body.error : `${body.error}.`;
        }
    }
    return errorMessage(error);
}
