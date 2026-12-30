import { ApiError } from '@sedaia/api';
import type {
    ReleaseBuildCreate,
    ReleaseBuildEdit,
    ReleaseResponse,
    ReleaseUploadResponse,
} from '~/types';
import type { UploadProgress } from '../renders';
import { buildRoute, releaseRoute, sendRelease } from './send';

/**
 * POST /v2/admin/releases/{id}/builds — adds a build, without its file, after the others. A
 * single-build project's build leaves its key out and gets `bundle`. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a bad field or a
 *     multi-build project's build without a key, or 409 when the release is scheduled or being
 *     deleted, already has that key or file name, or is single-build and has its build. The
 *     `ApiError` is its `cause`.
 */
export function createBuild(
    id: string,
    build: ReleaseBuildCreate,
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id, '/builds'),
        'POST',
        build,
        'Could not add the build',
    );
}

/**
 * PATCH /v2/admin/releases/{id}/builds/{buildId} — changes the fields sent, checked against the
 * build's own `updatedAt`. A new file name on an uploaded draft build forgets its file. Answers
 * the release.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a bad field, or 409 when
 *     the build changed since `updatedAt`, its key or file name is locked (published, or the
 *     release is scheduled), or the release already has that key or file name. The `ApiError` is
 *     its `cause`.
 */
export function patchBuild(
    id: string,
    buildId: string,
    edit: ReleaseBuildEdit & { updatedAt: string },
): Promise<ReleaseResponse> {
    return sendRelease(
        buildRoute(id, buildId),
        'PATCH',
        edit,
        'Could not save the build',
    );
}

/**
 * PUT /v2/admin/releases/{id}/builds/order — puts the builds in this order. `buildIds` must be
 * every build of the release, deleted ones included. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 409 `stale_row` when the ids aren't
 *     exactly the release's builds, as after someone else added or removed one. The `ApiError` is
 *     its `cause`.
 */
export function orderBuilds(
    id: string,
    buildIds: readonly string[],
): Promise<ReleaseResponse> {
    return sendRelease(
        releaseRoute(id, '/builds/order'),
        'PUT',
        { buildIds },
        'Could not reorder the builds',
    );
}

/**
 * POST /v2/admin/releases/{id}/builds/{buildId}/upload — starts replacing a build's file, with
 * the size, type and SHA-256 the browser found. Answers where to `PUT` it, for
 * {@link putBuildFile}, and the release, whose build now has no verified file.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a type that isn't allowed
 *     or a file too large, or 409 when the build's file is locked. The `ApiError` is its `cause`.
 */
export function startBuildUpload(
    id: string,
    buildId: string,
    file: { size: number; contentType: string; sha256: string },
): Promise<ReleaseUploadResponse> {
    return sendRelease<ReleaseUploadResponse>(
        buildRoute(id, buildId, '/upload'),
        'POST',
        file,
        'Could not start the upload',
    );
}

/**
 * PUTs a build's file to the presigned URL {@link startBuildUpload} answered, reporting how much
 * has been sent. The URL is for the storage bucket, not the API, so no cookies go with it, and a
 * refusal is the bucket's own XML: only its status is kept. `fetch` can't report an upload's
 * progress, so this goes through `XMLHttpRequest`.
 *
 * @param signal Stops the upload, which then rejects with an `AbortError`.
 * @throws {ApiError} When the bucket refuses it, as for an expired URL (403).
 * @throws {TypeError} When the network fails.
 */
export function putBuildFile(
    upload: ReleaseUploadResponse['upload'],
    file: Blob,
    onProgress?: UploadProgress,
    signal?: AbortSignal,
): Promise<void> {
    const context = 'Could not upload the file';
    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason);
            return;
        }
        const xhr = new XMLHttpRequest();
        xhr.open(upload.method, upload.url);
        for (const [name, value] of Object.entries(upload.headers)) {
            xhr.setRequestHeader(name, value);
        }
        xhr.upload.onprogress = (event) => {
            onProgress?.(event.loaded, event.total || file.size);
        };
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                onProgress?.(file.size, file.size);
                resolve();
                return;
            }
            reject(new ApiError(context, xhr.status));
        };
        xhr.onerror = () =>
            reject(new TypeError(`${context}: the network failed`));
        xhr.onabort = () => reject(signal?.reason);
        signal?.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.send(file);
    });
}

/**
 * POST /v2/admin/releases/{id}/builds/{buildId}/upload/finish — has the API check the uploaded
 * file's size and SHA-256 against what the upload declared, and record it on the build. Answers
 * the release.
 *
 * @throws {Error} With the API's own message when it refuses: 404 for an upload abandoned or
 *     replaced, 409 when a newer upload was started, or 422 `object_missing`, `size_mismatch` or
 *     `hash_mismatch` (the uploaded file is then removed). The `ApiError` is its `cause`.
 */
export function finishBuildUpload(
    id: string,
    buildId: string,
    uploadId: string,
): Promise<ReleaseResponse> {
    return sendRelease(
        buildRoute(id, buildId, '/upload/finish'),
        'POST',
        { uploadId },
        'Could not verify the upload',
    );
}

/**
 * POST /v2/admin/releases/{id}/builds/{buildId}/publish — publishes one draft build inside a
 * published release, copying its file to the CDN. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 409 when the build changed since
 *     `updatedAt`, the release isn't published, the build has no verified file
 *     (`not_publishable`) or a file is already at its path (`object_exists`), or 502 when the copy
 *     failed. The `ApiError` is its `cause`.
 */
export function publishBuild(
    id: string,
    buildId: string,
    updatedAt: string,
): Promise<ReleaseResponse> {
    return sendRelease(
        buildRoute(id, buildId, '/publish'),
        'POST',
        { updatedAt },
        'Could not publish the build',
    );
}

/**
 * DELETE /v2/admin/releases/{id}/builds/{buildId} — removes a draft build and its file now, or
 * schedules a published one for deletion in a week. Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 409 when the build changed since
 *     `updatedAt`, is already being deleted, or is the release's last published build
 *     (`last_published`). The `ApiError` is its `cause`.
 */
export function deleteBuild(
    id: string,
    buildId: string,
    updatedAt: string,
): Promise<ReleaseResponse> {
    return sendRelease(
        buildRoute(id, buildId),
        'DELETE',
        { updatedAt },
        'Could not delete the build',
    );
}

/**
 * POST /v2/admin/releases/{id}/builds/{buildId}/restore — cancels a build's scheduled deletion.
 * Answers the release.
 *
 * @throws {Error} With the API's own message when it refuses: 409 when it isn't being deleted,
 *     its time has passed, or it changed since `updatedAt`. The `ApiError` is its `cause`.
 */
export function restoreBuild(
    id: string,
    buildId: string,
    updatedAt: string,
): Promise<ReleaseResponse> {
    return sendRelease(
        buildRoute(id, buildId, '/restore'),
        'POST',
        { updatedAt },
        'Could not restore the build',
    );
}
