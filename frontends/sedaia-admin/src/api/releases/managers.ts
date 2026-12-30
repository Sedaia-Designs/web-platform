import { query } from '@solidjs/router';
import { fetchJson } from '@sedaia/api';
import type { ReleaseProjectManager } from '~/types';
import { adminRoute } from '../routes';
import { guardSession } from '../session';
import { sendRaw } from './send';

/** `/v2/admin/releases/projects/{slug}/managers` followed by `rest`. */
function managersRoute(slug: string, rest = ''): string {
    return adminRoute(
        `/releases/projects/${encodeURIComponent(slug)}/managers${rest}`,
    );
}

/**
 * GET /v2/admin/releases/projects/{slug}/managers — the users granted manage on the project, by
 * username. Root and sudoers manage every project and are listed only with a grant. Needs manage
 * on the project. Cached per project.
 *
 * @throws {ApiError} With status 404 when no project has that slug, or 403 `Forbidden` without
 *     manage.
 */
export const listManagers = query(
    (slug: string): Promise<ReleaseProjectManager[]> =>
        guardSession(
            fetchJson<ReleaseProjectManager[]>(
                managersRoute(slug),
                'Could not load the managers',
                { cache: 'no-store' },
            ),
        ),
    'listManagers',
);

/**
 * PUT /v2/admin/releases/projects/{slug}/managers/{username} — makes the user a manager. Needs
 * manage on the project and a passkey step-up. Answers the manager (201 when new, 200 when they
 * already were).
 *
 * @throws {ApiError} 400 for a root or sudoer, who already manage every project; 403 `Forbidden`
 *     without manage or `Elevation required` without a step-up; 404 for an unknown project, or an
 *     unknown or disabled user; or 409 `self_change` for the caller's own account. Read it with
 *     `releaseErrorMessage`.
 */
export function addManager(
    slug: string,
    username: string,
): Promise<ReleaseProjectManager> {
    return sendRaw(
        managersRoute(slug, `/${encodeURIComponent(username)}`),
        'PUT',
        undefined,
        'Could not add the manager',
    );
}

/**
 * DELETE /v2/admin/releases/projects/{slug}/managers/{username} — removes a manager. Needs
 * manage on the project and a passkey step-up. Answers the remaining managers.
 *
 * @throws {ApiError} With status 403 `Forbidden` without manage or `Elevation required` without a
 *     step-up, 404 for an unknown project or a user who isn't a manager, or 409 `self_change` for
 *     the caller's own account. Read it with `releaseErrorMessage`.
 */
export function removeManager(
    slug: string,
    username: string,
): Promise<ReleaseProjectManager[]> {
    return sendRaw(
        managersRoute(slug, `/${encodeURIComponent(username)}`),
        'DELETE',
        undefined,
        'Could not remove the manager',
    );
}
