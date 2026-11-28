import { query } from '@solidjs/router';
import { ApiError, fetchJson } from '@sedaia/api';
import type {
    ErrorResponse,
    RenderResponse,
} from '@sedaia/types/api/v2/responses';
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
        const body = (error as ApiError | undefined)?.body as
            Partial<ErrorResponse> | undefined;
        if (error instanceof ApiError && typeof body?.error === 'string') {
            throw new Error(body.error, { cause: error });
        }
        throw error;
    }
}
