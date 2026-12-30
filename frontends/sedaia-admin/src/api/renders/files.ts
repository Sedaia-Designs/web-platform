import { ApiError, request } from '@sedaia/api';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import type { VariantName } from '~/lib/renders/variants';
import { guardSession } from '~/api';
import { withApiMessage } from './error';
import { renderImageRoute, renderImageUrl, stagedVariantUrl } from './urls';

/** The image types a render can have, as `<input accept>` and the API take them. */
export const RENDER_IMAGE_TYPES = [
    'image/avif',
    'image/png',
    'image/jpeg',
    'image/webp',
] as const;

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
