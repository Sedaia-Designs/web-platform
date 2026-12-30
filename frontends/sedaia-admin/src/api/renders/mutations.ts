import { fetchJson, request } from '@sedaia/api';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { adminRoute } from '../routes';
import { guardSession } from '../session';
import { withApiMessage } from './error';
import type { RENDER_IMAGE_TYPES } from './files';
import { renderImageRoute } from './urls';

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
 * PATCH /v2/admin/renders/{id}/publish — moves a scheduled render, published for a later date, to
 * `publishDate`, or to today when it's `null`, and answers it. In another year its files move to
 * that year's CDN folder.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for a date before today, or 409
 *     once its date has come (it's public, and its path is fixed), or when it changed since
 *     `updatedAt`. The `ApiError` is its `cause`.
 */
export async function rescheduleRender(
    id: string,
    publish: { updatedAt: string; publishDate: string | null },
): Promise<RenderResponse> {
    try {
        return await guardSession(
            fetchJson<RenderResponse>(
                adminRoute(`/renders/${encodeURIComponent(id)}/publish`),
                'Could not reschedule the render',
                {
                    method: 'PATCH',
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
 * DELETE /v2/admin/renders/{id}/publish — unschedules a scheduled render: its files move back to
 * staging and it's unpublished again. Answers the unpublished render.
 *
 * @throws {Error} With the API's own message when it refuses: 409 once its date has come, or when
 *     it changed since `updatedAt`. The `ApiError` is its `cause`.
 */
export async function unscheduleRender(
    id: string,
    updatedAt: string,
): Promise<RenderResponse> {
    try {
        return await guardSession(
            fetchJson<RenderResponse>(
                adminRoute(`/renders/${encodeURIComponent(id)}/publish`),
                'Could not unschedule the render',
                {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ updatedAt }),
                    cache: 'no-store',
                },
            ),
        );
    } catch (error) {
        throw withApiMessage(error);
    }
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
