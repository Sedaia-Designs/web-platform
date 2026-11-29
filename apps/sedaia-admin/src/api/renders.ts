import { query } from '@solidjs/router';
import { ApiError, errorMessage, fetchJson, request } from '@sedaia/api';
import type {
    ErrorResponse,
    RenderFilesResponse,
    RenderResponse,
} from '@sedaia/types/api/v2/responses';
import type { VariantName } from '~/images/variants';
import { adminRoute } from './routes';
import { guardSession } from './session';

/**
 * GET /v2/admin/renders — every render in the catalog, hidden and unpublished ones included:
 * unpublished first, then newest publish date first.
 */
export const listRenders = query(
    (): Promise<RenderResponse[]> =>
        guardSession(
            fetchJson<RenderResponse[]>(
                adminRoute('/renders'),
                'Could not load the renders',
                { cache: 'no-store' },
            ),
        ),
    'listRenders',
);

/**
 * GET /v2/admin/renders/tags — every tag any render uses, hidden and unpublished ones included,
 * once each and sorted.
 */
export const listRenderTags = query(
    (): Promise<string[]> =>
        guardSession(
            fetchJson<string[]>(
                adminRoute('/renders/tags'),
                'Could not load the render tags',
                { cache: 'no-store' },
            ),
        ),
    'listRenderTags',
);

/**
 * GET /v2/admin/renders/{id} — one render from the catalog, hidden and unpublished ones
 * included. Cached per id, so a route's preload and its page share one request.
 *
 * @throws {ApiError} With status 404 when no render has that id.
 */
export const getRender = query(
    (id: string): Promise<RenderResponse> =>
        guardSession(
            fetchJson<RenderResponse>(
                adminRoute(`/renders/${encodeURIComponent(id)}`),
                'Could not load the render',
                { cache: 'no-store' },
            ),
        ),
    'getRender',
);

/**
 * GET /v2/admin/renders/{id}/files — what storage holds of a render's image, preview and
 * thumbnail: in staging while it's unpublished, or in its CDN folder once it's published. A
 * missing file has `stored: null`. Cached per id; revalidate it after uploading any of them.
 *
 * @throws {ApiError} With status 404 when no render has that id.
 */
export const getRenderFiles = query(
    (id: string): Promise<RenderFilesResponse> =>
        guardSession(
            fetchJson<RenderFilesResponse>(
                adminRoute(`/renders/${encodeURIComponent(id)}/files`),
                "Could not check the render's files",
                { cache: 'no-store' },
            ),
        ),
    'getRenderFiles',
);

/**
 * Downloads a render's saved image, staged or on the CDN, as a `File` named after it, so its
 * preview and thumbnail can be made again.
 *
 * @throws {Error} When it can't be downloaded, as for a render whose image was never uploaded.
 */
export async function downloadRenderImage(
    render: RenderResponse,
): Promise<File> {
    let res: Response;
    try {
        res = await guardSession(
            request(
                renderImageUrl(render),
                "Could not download the render's image",
                {
                    cache: 'no-store',
                },
            ),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
    const blob = await res.blob();
    return new File([blob], render.originalImage, { type: blob.type });
}

/** The render editor's fields, sent with the `updatedAt` of the version it loaded. */
export interface RenderEdit {
    updatedAt: string;
    displayName: string;
    description: string;
    /** Empty or `null` falls back to the display name. */
    imageAlt: string | null;
    tags: string[];
    hidden: boolean;
    mature: boolean;
}

/**
 * PATCH /v2/admin/renders/{id} — saves the editor's fields and answers the saved render.
 *
 * @throws {Error} With the API's own message, which can be shown as-is, when it refuses the save:
 *     409 when the render changed since `edit.updatedAt`, 404 when no render has that id, or 400
 *     for a field it rejects. The `ApiError` is its `cause`.
 */
export async function patchRender(
    id: string,
    edit: RenderEdit,
): Promise<RenderResponse> {
    try {
        return await guardSession(
            fetchJson<RenderResponse>(
                adminRoute(`/renders/${encodeURIComponent(id)}`),
                'Could not save the render',
                {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(edit),
                    cache: 'no-store',
                },
            ),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
}

/** The image types a render can have, as `<input accept>` and the API take them. */
export const RENDER_IMAGE_TYPES = [
    'image/avif',
    'image/png',
    'image/jpeg',
    'image/webp',
] as const;

/** A new render's fields: the editor's, and the type and size of the image it will upload. */
export interface RenderCreate extends Omit<RenderEdit, 'updatedAt'> {
    image: {
        contentType: (typeof RENDER_IMAGE_TYPES)[number];
        width: number;
        height: number;
    };
}

/**
 * POST /v2/admin/renders — adds an unpublished render and answers it. Its image is uploaded
 * after, with {@link uploadRenderImage}.
 *
 * @throws {Error} With the API's own message, which can be shown as-is, when it refuses a field
 *     (400). The `ApiError` is its `cause`.
 */
export async function createRender(
    render: RenderCreate,
): Promise<RenderResponse> {
    try {
        return await guardSession(
            fetchJson<RenderResponse>(
                adminRoute('/renders'),
                'Could not add the render',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(render),
                    cache: 'no-store',
                },
            ),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
}

/**
 * PATCH /v2/admin/renders/{id}/image — gives an unpublished render a new image's type and size,
 * and answers it. Its staged image, preview and thumbnail are deleted, as they were made from the
 * old image; upload the new ones after, with {@link uploadRenderImage} and
 * {@link uploadRenderVariant}.
 *
 * @throws {Error} With the API's own message when it refuses: 409 once the render is published or
 *     when it changed since `updatedAt`, 400 for a type renders can't have, or 502 when the old
 *     files couldn't be removed. The `ApiError` is its `cause`.
 */
export async function changeRenderImage(
    id: string,
    change: { updatedAt: string; image: RenderCreate['image'] },
): Promise<RenderResponse> {
    try {
        return await guardSession(
            fetchJson<RenderResponse>(
                renderImageRoute(id),
                'Could not change the image',
                {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(change),
                    cache: 'no-store',
                },
            ),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
}

/** Called as an upload sends, with the bytes sent so far and its size. */
export type UploadProgress = (sent: number, total: number) => void;

/**
 * PUT /v2/admin/renders/{id}/image — uploads an unpublished render's one image into staging,
 * replacing any earlier upload. The file goes as the request body, so it must be the type the
 * render was created with.
 *
 * @throws {Error} With the API's own message when it refuses the file: 415 for another type
 *     (sent or in its bytes), 422 when it isn't the size the render was saved for, 413 when
 *     it's too large, or 409 once the render is published. The `ApiError` is its `cause`.
 */
export async function uploadRenderImage(
    id: string,
    image: File,
    onProgress?: UploadProgress,
): Promise<void> {
    await upload(
        renderImageRoute(id),
        image,
        'Could not upload the image',
        onProgress,
    );
}

/**
 * PUT /v2/admin/renders/{id}/image/{variant} — uploads a render's preview or thumbnail, a WebP
 * made in the browser, beside its image: into staging while it's unpublished, where Publish
 * needs both, or over the one in its CDN folder once it's published.
 *
 * @throws {Error} With the API's own message when it refuses the file, as
 *     {@link uploadRenderImage} does, though publishing doesn't stop it (409 only while the
 *     render is scheduled for deletion). The `ApiError` is its `cause`.
 */
export async function uploadRenderVariant(
    id: string,
    variant: VariantName,
    webp: Blob,
    onProgress?: UploadProgress,
): Promise<void> {
    await upload(
        stagedVariantUrl(id, variant),
        webp,
        `Could not upload the ${variant}`,
        onProgress,
    );
}

/**
 * PUTs a file as the request body, reporting how much has been sent. `fetch` can't report an
 * upload's progress, so this goes through `XMLHttpRequest`, failing the way `request` does.
 */
async function upload(
    url: string,
    file: Blob,
    context: string,
    onProgress?: UploadProgress,
): Promise<void> {
    try {
        await guardSession(
            new Promise<void>((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('PUT', url);
                xhr.setRequestHeader('Content-Type', file.type);
                xhr.upload.onprogress = (event) => {
                    onProgress?.(event.loaded, event.total || file.size);
                };
                xhr.onload = () => {
                    if (xhr.status >= 200 && xhr.status < 300) {
                        onProgress?.(file.size, file.size);
                        resolve();
                        return;
                    }
                    let body: unknown;
                    try {
                        body = JSON.parse(xhr.responseText);
                    } catch {
                        body = undefined;
                    }
                    reject(new ApiError(context, xhr.status, body));
                };
                xhr.onerror = () =>
                    reject(new TypeError(`${context}: the network failed`));
                xhr.onabort = () =>
                    reject(new TypeError(`${context}: the upload was stopped`));
                xhr.send(file);
            }),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
}

/**
 * POST /v2/admin/renders/{id}/publish — publishes a saved, unpublished render and answers it:
 * today when `publishDate` is `null`, or scheduled for that date. Saving never publishes; only
 * this does. Its staged files move to its CDN folder either way.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a date before today, or
 *     409 when the render changed or was published since `updatedAt`, or has no image yet. The
 *     `ApiError` is its `cause`.
 */
export async function publishRender(
    id: string,
    publish: { updatedAt: string; publishDate: string | null },
): Promise<RenderResponse> {
    try {
        return await guardSession(
            fetchJson<RenderResponse>(
                adminRoute(`/renders/${encodeURIComponent(id)}/publish`),
                'Could not publish the render',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(publish),
                    cache: 'no-store',
                },
            ),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
}

/**
 * Where a render's image is shown from: the CDN once it's published, or the API's copy of the
 * staged upload before then. A changed image keeps the staged URL, so it carries the upload time
 * to make the browser load the new one.
 */
export function renderImageUrl(render: RenderResponse): string {
    return render.basePath === null
        ? `${renderImageRoute(render.id)}${versionQuery(render.uploadTimestamp)}`
        : `/creations${render.basePath}${render.originalImage}`;
}

/** GET and PUT /v2/admin/renders/{id}/image. */
function renderImageRoute(id: string): string {
    return adminRoute(`/renders/${encodeURIComponent(id)}/image`);
}

/**
 * GET /v2/admin/renders/{id}/image/{variant} — an unpublished render's staged preview or
 * thumbnail. Once it's published, its variants are on the CDN beside its image instead.
 *
 * @param version The render's `uploadTimestamp`, for a URL to show it with: a changed image's
 *     variants keep their URL, so this makes the browser load the new ones. Omit it to upload.
 */
export function stagedVariantUrl(
    id: string,
    variant: VariantName,
    version?: string,
): string {
    return `${renderImageRoute(id)}/${variant}${versionQuery(version)}`;
}

/** A query naming which upload a staged file's URL shows, or nothing without one. */
function versionQuery(version: string | undefined): string {
    return version === undefined ? '' : `?v=${encodeURIComponent(version)}`;
}

/**
 * DELETE /v2/admin/renders/{id} — schedules a render for deletion, after the user typed its slug
 * to confirm, and answers it with its `deleteAfter`. Its files and row are removed a day later
 * while it's unpublished, or a week later once it's published; until then {@link restoreRender}
 * brings it back. Deleting a render that's already scheduled removes it at once, answering
 * `null`. Its failure is left as the `ApiError`, so a step-up wrapper can read a 403 and retry:
 * wrap it in `withConfirmation`, since the API asks for a password confirmation first.
 *
 * @throws {ApiError} 403 `'Confirmation required'` without a password confirmation, 400 when
 *     `slug` isn't the render's, 404 when no render has that id, or 502 when an immediate delete
 *     couldn't remove every file (the API's hourly cleanup then finishes it).
 */
export async function deleteRender(
    id: string,
    slug: string,
): Promise<RenderResponse | null> {
    const res = await guardSession(
        request(
            adminRoute(`/renders/${encodeURIComponent(id)}`),
            'Could not delete the render',
            {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ slug }),
                cache: 'no-store',
            },
        ),
    );
    return res.status === 204 ? null : ((await res.json()) as RenderResponse);
}

/**
 * POST /v2/admin/renders/{id}/restore — cancels a render's scheduled deletion and answers it.
 *
 * @throws {Error} With the API's own message when it refuses: 409 when it isn't scheduled for
 *     deletion, or its time has passed. The `ApiError` is its `cause`.
 */
export async function restoreRender(id: string): Promise<RenderResponse> {
    try {
        return await guardSession(
            fetchJson<RenderResponse>(
                adminRoute(`/renders/${encodeURIComponent(id)}/restore`),
                'Could not restore the render',
                { method: 'POST', cache: 'no-store' },
            ),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
}

/** The message to show for a failed render call: the API's own when it gave one. */
export function renderErrorMessage(error: unknown): string {
    return apiRefusal(error) ?? errorMessage(error);
}

/** A failed call's error, as an `Error` with the API's own message when it gave one. */
function withApiMessage(error: unknown): unknown {
    const message = apiRefusal(error);
    return message === undefined ? error : new Error(message, { cause: error });
}

/** The `error` an `ApiError`'s body carries, which can be shown as-is, or `undefined`. */
function apiRefusal(error: unknown): string | undefined {
    if (!(error instanceof ApiError)) return undefined;
    const body = error.body as Partial<ErrorResponse> | undefined;
    return typeof body?.error === 'string' ? body.error : undefined;
}
