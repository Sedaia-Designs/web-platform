import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from '~/env.ts';
import type { ReleaseErrorCode, ReleaseErrorResponse } from './types';

/** Answers a refused release request in the `{ code, message }` shape. */
export function releaseError(
    c: Context<AppEnv>,
    status: ContentfulStatusCode,
    code: ReleaseErrorCode,
    message: string,
): Response {
    return c.json<ReleaseErrorResponse>({ code, message }, status);
}

/** What each unique, foreign key or check constraint the release routes can trip means for the panel. */
const CONSTRAINT_MESSAGES: Record<string, string> = {
    release_projects_slug_key: 'Another project already uses this slug.',
    release_projects_cdn_prefix_key:
        'Another project already uses this CDN folder.',
    release_branches_pkey: 'Each branch needs its own key.',
    release_branches_project_id_prefix_key:
        'Each branch needs its own prefix. To swap two prefixes, save a free one in between.',
    release_branches_project_id_display_order_key:
        'Each branch needs its own place in the order.',
    releases_project_id_branch_key_fkey:
        "A branch that has releases can't be removed.",
    releases_project_id_branch_key_version_key:
        'This branch already has a release with this version.',
    release_builds_single_build:
        'A release has more than one build, so the project must stay multi-build.',
    release_status_latest: 'Another release took Latest meanwhile. Try again.',
    release_status_recommended:
        'Another release took Recommended meanwhile. Try again.',
};

/**
 * The 409 message for a database error a request can cause, such as a duplicate version, or
 * `null` for any other error, which is a bug.
 */
export function conflictMessage(error: unknown): string | null {
    if (typeof error !== 'object' || error === null) return null;
    const { code, constraint } = error as {
        code?: unknown;
        constraint?: unknown;
    };
    // unique_violation, foreign_key_violation, check_violation
    if (code !== '23505' && code !== '23503' && code !== '23514') return null;
    if (typeof constraint !== 'string') return null;
    return CONSTRAINT_MESSAGES[constraint] ?? null;
}
