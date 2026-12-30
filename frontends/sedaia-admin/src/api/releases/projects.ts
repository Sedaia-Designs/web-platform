import { fetchJson } from '@sedaia/api';
import type { ReleaseProjectInput, ReleaseProjectResponse } from '~/types';
import { adminRoute } from '../routes';
import { guardSession } from '../session';

/** Sends a project as JSON. Failures stay `ApiError`s, so a step-up wrapper can read a 403. */
function sendProject(
    url: string,
    method: string,
    body: unknown,
    failure: string,
): Promise<ReleaseProjectResponse> {
    return guardSession(
        fetchJson<ReleaseProjectResponse>(url, failure, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            cache: 'no-store',
        }),
    );
}

/**
 * POST /v2/admin/releases/projects — creates a project with its branches, in display order.
 * Sudoers only. Answers the project.
 *
 * @throws {ApiError} 400 for a bad field, 403 `Forbidden` for a user below sudoer, or 409 when
 *     another project has the slug or CDN folder. Read it with `releaseErrorMessage`.
 */
export function createProject(
    project: ReleaseProjectInput,
): Promise<ReleaseProjectResponse> {
    return sendProject(
        adminRoute('/releases/projects'),
        'POST',
        project,
        'Could not create the project',
    );
}

/**
 * PATCH /v2/admin/releases/projects/{slug} — saves every setting and the branches, in display
 * order; branches left out are removed. Sudoers only. Answers the project, under its new slug if
 * that changed. Wrap it in `withConfirmation`: changing the CDN folder, version folders or a
 * branch prefix needs a password confirmation.
 *
 * @throws {ApiError} 400 for a bad field; 403 `Confirmation required` for a path change without a
 *     confirmation, or `Forbidden` below sudoer; 409 `stale_row` when it changed since
 *     `updatedAt`, or `conflict` when a published project's paths would change, a removed branch
 *     has releases, or another project has the slug or CDN folder.
 */
export function patchProject(
    slug: string,
    project: ReleaseProjectInput & { updatedAt: string },
): Promise<ReleaseProjectResponse> {
    return sendProject(
        adminRoute(`/releases/projects/${encodeURIComponent(slug)}`),
        'PATCH',
        project,
        'Could not save the project',
    );
}
