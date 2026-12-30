import { fetchJson } from '@sedaia/api';
import type { ReleaseResponse } from '~/types';
import { adminRoute } from '../routes';
import { guardSession } from '../session';
import { withReleaseMessage } from './error';

/** `/v2/admin/releases/{id}` followed by `rest`. */
export function releaseRoute(id: string, rest = ''): string {
    return adminRoute(`/releases/${encodeURIComponent(id)}${rest}`);
}

/** `/v2/admin/releases/{id}/builds/{buildId}` followed by `rest`. */
export function buildRoute(id: string, buildId: string, rest = ''): string {
    return releaseRoute(id, `/builds/${encodeURIComponent(buildId)}${rest}`);
}

/**
 * Sends `body` as JSON and answers the response, by default the release every release write
 * answers, rethrowing with the API's own message.
 */
export async function sendRelease<T = ReleaseResponse>(
    url: string,
    method: string,
    body: unknown,
    failure: string,
): Promise<T> {
    try {
        return await guardSession(
            fetchJson<T>(url, failure, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                cache: 'no-store',
            }),
        );
    } catch (error) {
        throw withReleaseMessage(error);
    }
}

/**
 * Sends `body` (none, when `undefined`) as JSON and answers the response. Failures stay
 * `ApiError`s, unlike {@link sendRelease}, so a step-up wrapper can read a 403 `Elevation
 * required` or `Confirmation required`.
 */
export function sendRaw<T>(
    url: string,
    method: string,
    body: unknown,
    failure: string,
): Promise<T> {
    return guardSession(
        fetchJson<T>(url, failure, {
            method,
            ...(body === undefined
                ? {}
                : {
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(body),
                  }),
            cache: 'no-store',
        }),
    );
}
