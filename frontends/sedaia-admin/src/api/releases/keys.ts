import { query } from '@solidjs/router';
import { fetchJson } from '@sedaia/api';
import type {
    ApiKeyCreated,
    ApiKeyScope,
    ApiKeySetup,
    ApiKeySummary,
} from '~/types';
import { adminRoute } from '../routes';
import { guardSession } from '../session';
import { sendRaw } from './send';

/** `/v2/admin/releases/projects/{slug}/keys` followed by `rest`. */
function keysRoute(slug: string, rest = ''): string {
    return adminRoute(
        `/releases/projects/${encodeURIComponent(slug)}/keys${rest}`,
    );
}

/** What `POST /keys` takes: the branches default to every branch, the expiry to the API's default. */
export interface ApiKeyCreate {
    name: string;
    scope: ApiKeyScope;
    /** Branch keys the key may write; empty or left out means every branch. */
    branches?: string[];
    expiresInDays?: number;
}

/**
 * GET /v2/admin/releases/projects/{slug}/keys — a project's CI keys, revoked and expired ones
 * included, with their status. Needs manage on the project. Cached per project.
 *
 * @throws {ApiError} With status 404 when no project has that slug, or 403 `Forbidden` without
 *     manage.
 */
export const listKeys = query(
    (slug: string): Promise<ApiKeySummary[]> =>
        guardSession(
            fetchJson<ApiKeySummary[]>(
                keysRoute(slug),
                'Could not load the CI keys',
                { cache: 'no-store' },
            ),
        ),
    'listKeys',
);

/**
 * POST /v2/admin/releases/projects/{slug}/keys — creates a CI key. Needs manage on the project
 * and a passkey step-up. Answers the key, its setup and the token, which this is the only call
 * to carry.
 *
 * @throws {ApiError} 400 for a bad field or a branch the project doesn't have, 403 `Forbidden`
 *     without manage or `Elevation required` without a step-up, 404 for an unknown project, or
 *     409 `name_taken` when the project has a key by that name. Read it with
 *     `releaseErrorMessage`.
 */
export function createKey(
    slug: string,
    key: ApiKeyCreate,
): Promise<ApiKeyCreated> {
    return sendRaw(keysRoute(slug), 'POST', key, 'Could not create the CI key');
}

/**
 * GET /v2/admin/releases/projects/{slug}/keys/{id}/setup — the setup block for a key, built on
 * demand, without the token. Needs manage on the project.
 *
 * @throws {ApiError} With status 404 for an unknown project or key, or 403 `Forbidden` without
 *     manage.
 */
export function getKeySetup(slug: string, id: string): Promise<ApiKeySetup> {
    return guardSession(
        fetchJson<ApiKeySetup>(
            keysRoute(slug, `/${encodeURIComponent(id)}/setup`),
            'Could not load the CI setup',
            { cache: 'no-store' },
        ),
    );
}

/**
 * POST /v2/admin/releases/projects/{slug}/keys/{id}/revoke — revokes a key for good. Needs manage
 * on the project and a passkey step-up. Answers the key; one already revoked answers 200
 * unchanged.
 *
 * @throws {ApiError} With status 403 `Forbidden` without manage or `Elevation required` without
 *     a step-up, or 404 for an unknown project or key.
 */
export function revokeKey(slug: string, id: string): Promise<ApiKeySummary> {
    return sendRaw(
        keysRoute(slug, `/${encodeURIComponent(id)}/revoke`),
        'POST',
        undefined,
        'Could not revoke the CI key',
    );
}
