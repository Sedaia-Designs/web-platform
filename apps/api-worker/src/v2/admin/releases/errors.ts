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
    extra: Omit<ReleaseErrorResponse, 'code' | 'message'> = {},
): Response {
    return c.json<ReleaseErrorResponse>({ code, message, ...extra }, status);
}

/** The 409 message when a single-build project's release would get a second build. */
export const SINGLE_BUILD_MESSAGE =
    'This project is single-build, so each release holds one build.';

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
    release_builds_release_id_build_key_key:
        'This release already has a build with this key.',
    release_builds_release_id_file_name_key:
        'This release already has a build with this file name.',
    release_builds_release_id_display_order_key:
        'Each build needs its own place in the order.',
    release_builds_cdn_path_key:
        'Another build is already published at this path.',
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

/**
 * {@link conflictMessage} for a write that adds builds, where the single-build trigger means a
 * second build, not a project setting.
 */
export function buildConflictMessage(error: unknown): string | null {
    const message = conflictMessage(error);
    if (message === null) return null;
    const { constraint } = error as { constraint: string };
    return constraint === 'release_builds_single_build'
        ? SINGLE_BUILD_MESSAGE
        : message;
}

/** The 409 message when a listing's platform and identity are already on a project. */
const LISTING_CONFLICT_MESSAGE = 'This listing is already on a project.';

/**
 * The 409 message for a listing write that tripped the `(platform, identity)` unique constraint,
 * or `null` for any other error.
 */
export function listingConflictMessage(error: unknown): string | null {
    if (typeof error !== 'object' || error === null) return null;
    const { code, constraint } = error as {
        code?: unknown;
        constraint?: unknown;
    };
    return code === '23505' &&
        constraint === 'release_listings_platform_identity_key'
        ? LISTING_CONFLICT_MESSAGE
        : null;
}
