import { fetchJson, request } from '@sedaia/api';
import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import type { ReleaseCreate, ReleaseEdit, ReleaseResponse } from '~/types';
import { adminRoute } from '../routes';
import { guardSession } from '../session';
import { withReleaseMessage } from './error';

function releaseRoute(id: string, rest = ''): string {
    return adminRoute(`/releases/${encodeURIComponent(id)}${rest}`);
}

/** Sends `body` as JSON and answers the release, rethrowing with the API's own message. */
async function sendRelease(
    url: string,
    method: string,
    body: unknown,
    failure: string,
): Promise<ReleaseResponse> {
    try {
        return await guardSession(
            fetchJson<ReleaseResponse>(url, failure, {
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
 * POST /v2/admin/releases/projects/{slug}/releases — creates a draft release in a project.
 * Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a malformed version or
 *     another branch's prefix, 404 for an unknown project or branch, or 409 when the branch
 *     already has that version. The `ApiError` is its `cause`.
 */
export function createRelease(
    slug: string,
    release: ReleaseCreate,
): Promise<ReleaseResponse> {
    return sendRelease(
        adminRoute(`/releases/projects/${encodeURIComponent(slug)}/releases`),
        'POST',
        release,
        'Could not create the release',
    );
}

/**
 * PATCH /v2/admin/releases/{id} — changes the fields sent; the rest keep their value. Answers the
 * release.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a bad field, or a branch
 *     or version change once published, or 409 when it changed since `updatedAt`, is scheduled
 *     for deletion, or the branch already has that version. The `ApiError` is its `cause`.
 */
export function patchRelease(
    id: string,
    edit: ReleaseEdit & { updatedAt: string },
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id),
        'PATCH',
        edit,
        'Could not save the release',
    );
}

/**
 * PUT /v2/admin/releases/{id}/labels — gives the release exactly these labels. An exclusive one
 * (Latest per branch, Recommended per project) moves from the release holding it. Labels don't
 * change the release's `updatedAt`, so none is sent. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for Latest with Deprecated, or
 *     409 for labels on a draft or a release scheduled for deletion. The `ApiError` is its
 *     `cause`.
 */
export function setReleaseLabels(
    id: string,
    labels: readonly ReleaseStatusLabel[],
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id, '/labels'),
        'PUT',
        { labels },
        'Could not save the labels',
    );
}

/**
 * POST /v2/admin/releases/{id}/publish — publishes a draft today when `date` is `null`, or
 * schedules it for that date, with the labels it takes as it goes out. Its builds' files are
 * copied to the CDN either way. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a date before today, 409
 *     when it changed since `updatedAt`, has a build without a verified file
 *     (`not_publishable`), or a file is already at a target path (`object_exists`), or 502 when
 *     a copy failed. The `ApiError` is its `cause`.
 */
export function publishRelease(
    id: string,
    publish: {
        updatedAt: string;
        date: string | null;
        labels: ReleaseStatusLabel[];
    },
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id, '/publish'),
        'POST',
        publish,
        'Could not publish the release',
    );
}

/**
 * POST /v2/admin/releases/{id}/unschedule — moves a scheduled release's files back to staging and
 * makes it a draft again, without its labels. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 409 once its date has come, or
 *     when it changed since `updatedAt`. The `ApiError` is its `cause`.
 */
export function unscheduleRelease(
    id: string,
    updatedAt: string,
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id, '/unschedule'),
        'POST',
        { updatedAt },
        'Could not unschedule the release',
    );
}

/**
 * PATCH /v2/admin/releases/{id} with only `hidden` — takes a published release out of the public
 * catalog, or puts it back. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 409 when it changed since
 *     `updatedAt`, or 400 before it's published. The `ApiError` is its `cause`.
 */
export function setReleaseHidden(
    id: string,
    edit: { updatedAt: string; hidden: boolean },
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id),
        'PATCH',
        edit,
        edit.hidden
            ? 'Could not hide the release'
            : 'Could not show the release',
    );
}

/**
 * DELETE /v2/admin/releases/{id} — schedules a release for deletion: a day out for a draft, a
 * week once published or scheduled, answering it with its `deleteAfter`. On a release already
 * scheduled for deletion, with `confirmVersion` (its displayed version, `R7.4.1`), it deletes it
 * now and answers `null`. Its failure is left as the `ApiError`, so a step-up wrapper can read a
 * 403 and retry: wrap a delete now in `withConfirmation`.
 *
 * @throws {ApiError} 403 `'Confirmation required'` for a delete now without a password
 *     confirmation, 400 for a mistyped version, 409 when it changed since `updatedAt`, or 502 when
 *     a delete now couldn't remove every file (the hourly cleanup then finishes it).
 */
export async function deleteRelease(
    id: string,
    remove: { updatedAt: string; confirmVersion?: string },
): Promise<ReleaseResponse | null> {
    const res = await guardSession(
        request(releaseRoute(id), 'Could not delete the release', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(remove),
            cache: 'no-store',
        }),
    );
    return res.status === 204 ? null : ((await res.json()) as ReleaseResponse);
}

/**
 * POST /v2/admin/releases/{id}/restore — cancels a release's scheduled deletion and answers it.
 *
 * @throws {Error} With the API's own message when it refuses: 409 when it isn't scheduled for
 *     deletion, its time has passed, or it changed since `updatedAt`. The `ApiError` is its
 *     `cause`.
 */
export function restoreRelease(
    id: string,
    updatedAt: string,
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id, '/restore'),
        'POST',
        { updatedAt },
        'Could not restore the release',
    );
}
