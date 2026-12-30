import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import {
    CREATIONS_PREFIX,
    RENDER_STAGING_PREFIX,
} from '~/v2/admin/constants.ts';

/** The R2 folder an unpublished render's files wait in, under its id. */
export function stagingFolder(render: Pick<RenderResponse, 'id'>): string {
    return `${RENDER_STAGING_PREFIX}${render.id}/`;
}

/** Where an unpublished render's image waits in R2. */
export function stagingKey(
    render: Pick<RenderResponse, 'id' | 'originalImage'>,
): string {
    return stagingFolder(render) + render.originalImage;
}

/** The R2 folder a render's files are in now: staging until it's published, then its CDN folder. */
export function renderFolder(
    render: Pick<RenderResponse, 'id' | 'basePath'>,
): string {
    return render.basePath === null
        ? stagingFolder(render)
        : `${CREATIONS_PREFIX}${render.basePath}`;
}
