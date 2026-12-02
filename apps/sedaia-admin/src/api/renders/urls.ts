import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import type { VariantName } from '~/lib/renders/variants';
import { adminRoute } from '../routes';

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
export function renderImageRoute(id: string): string {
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

/**
 * A published render's preview or thumbnail, in its CDN folder beside its image.
 *
 * @param basePath The render's `basePath`.
 * @param version The render's `variantsUpdatedAt`: a variant made again keeps its URL, so this
 *     makes the browser load the new one. `null` for one never stored through the API.
 */
export function publishedVariantUrl(
    basePath: string,
    variant: VariantName,
    version: string | null,
): string {
    return `/creations${basePath}${variant}.webp${versionQuery(version ?? undefined)}`;
}

/** A query naming which upload a staged file's URL shows, or nothing without one. */
function versionQuery(version: string | undefined): string {
    return version === undefined ? '' : `?v=${encodeURIComponent(version)}`;
}
