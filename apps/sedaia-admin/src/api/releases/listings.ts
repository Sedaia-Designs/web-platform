import type { ReleaseListingDetail } from '~/types';
import { adminRoute } from '../routes';
import { sendRelease } from './send';

/** `/v2/admin/releases/projects/{slug}/listings` followed by `rest`. */
function listingsRoute(slug: string, rest = ''): string {
    return adminRoute(
        `/releases/projects/${encodeURIComponent(slug)}/listings${rest}`,
    );
}

function send(
    url: string,
    method: string,
    body: unknown,
    failure: string,
): Promise<ReleaseListingDetail[]> {
    return sendRelease<ReleaseListingDetail[]>(url, method, body, failure);
}

/**
 * POST /v2/admin/releases/projects/{slug}/listings — adds a listing, which the API syncs first.
 * Sudoers only. Answers the project's whole list.
 *
 * @throws {Error} With the API's own message when it refuses: 400 for fields the platform
 *     refuses or branches the project doesn't have, 422 `listing_not_found`, `unknown_channels`
 *     or `xml_id_mismatch` when the platform says so (nothing is saved), or 409 when the listing
 *     already exists. The `ApiError` is its `cause`.
 */
export function createListing(
    slug: string,
    listing: { platform: string; fields: Record<string, unknown> },
): Promise<ReleaseListingDetail[]> {
    return send(
        listingsRoute(slug),
        'POST',
        listing,
        'Could not add the listing',
    );
}

/**
 * PATCH /v2/admin/releases/projects/{slug}/listings/{id} — changes the fields and/or Hidden,
 * checked against the listing's `updatedAt`; new fields are synced. Answers the whole list.
 *
 * @throws {Error} With the API's own message when it refuses: 400 or 422 as for
 *     {@link createListing}, or 409 `stale_row` when the listing changed since `updatedAt`. The
 *     `ApiError` is its `cause`.
 */
export function patchListing(
    slug: string,
    id: string,
    edit: {
        updatedAt: string;
        fields?: Record<string, unknown>;
        hidden?: boolean;
    },
): Promise<ReleaseListingDetail[]> {
    return send(
        listingsRoute(slug, `/${encodeURIComponent(id)}`),
        'PATCH',
        edit,
        'Could not save the listing',
    );
}

/**
 * PUT /v2/admin/releases/projects/{slug}/listings/order — puts the listings in this order.
 * `listingIds` must be every listing of the project. Answers the whole list.
 *
 * @throws {Error} With the API's own message when it refuses: 409 `stale_row` when the ids aren't
 *     exactly the project's listings. The `ApiError` is its `cause`.
 */
export function orderListings(
    slug: string,
    listingIds: readonly string[],
): Promise<ReleaseListingDetail[]> {
    return send(
        listingsRoute(slug, '/order'),
        'PUT',
        { listingIds },
        'Could not reorder the listings',
    );
}

/**
 * POST /v2/admin/releases/projects/{slug}/listings/{id}/sync — Check now. A failed sync is
 * recorded on the listing, not refused. Answers the whole list.
 *
 * @throws {Error} With the API's own message when it refuses, as 404 for a listing removed
 *     meanwhile. The `ApiError` is its `cause`.
 */
export function syncListing(
    slug: string,
    id: string,
): Promise<ReleaseListingDetail[]> {
    return send(
        listingsRoute(slug, `/${encodeURIComponent(id)}/sync`),
        'POST',
        {},
        'Could not check the listing',
    );
}

/**
 * DELETE /v2/admin/releases/projects/{slug}/listings/{id} — removes a listing at once. Answers
 * the whole list.
 *
 * @throws {Error} With the API's own message when it refuses. The `ApiError` is its `cause`.
 */
export function deleteListing(
    slug: string,
    id: string,
): Promise<ReleaseListingDetail[]> {
    return send(
        listingsRoute(slug, `/${encodeURIComponent(id)}`),
        'DELETE',
        undefined,
        'Could not remove the listing',
    );
}
