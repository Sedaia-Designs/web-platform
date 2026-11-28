import { query } from '@solidjs/router';
import { fetchJson } from '@sedaia/api';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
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
