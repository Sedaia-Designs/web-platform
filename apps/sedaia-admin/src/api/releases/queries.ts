import { query } from '@solidjs/router';
import { fetchJson } from '@sedaia/api';
import type {
    ListingPlatform,
    ReleaseListingDetail,
    ReleaseProjectResponse,
    ReleaseResponse,
    ReleaseSummary,
} from '~/types';
import { adminRoute } from '../routes';
import { guardSession } from '../session';

/**
 * GET /v2/admin/releases/projects — every release project with its branches in display order,
 * each with its Latest release and its draft and scheduled counts.
 */
export const listReleaseProjects = query(
    (): Promise<ReleaseProjectResponse[]> =>
        guardSession(
            fetchJson<ReleaseProjectResponse[]>(
                adminRoute('/releases/projects'),
                'Could not load the projects',
                { cache: 'no-store' },
            ),
        ),
    'listReleaseProjects',
);

/**
 * GET /v2/admin/releases/projects/{slug}/releases — a project's releases in every state, deleted
 * ones included: highest version first within each branch. Cached per project.
 *
 * @throws {ApiError} With status 404 when no project has that slug.
 */
export const listReleases = query(
    (slug: string): Promise<ReleaseSummary[]> =>
        guardSession(
            fetchJson<ReleaseSummary[]>(
                adminRoute(
                    `/releases/projects/${encodeURIComponent(slug)}/releases`,
                ),
                'Could not load the releases',
                { cache: 'no-store' },
            ),
        ),
    'listReleases',
);

/**
 * GET /v2/admin/releases/{id} — one release with everything the editor shows, deleted ones
 * included. Cached per id.
 *
 * @throws {ApiError} With status 404 when no release has that id.
 */
export const getRelease = query(
    (id: string): Promise<ReleaseResponse> =>
        guardSession(
            fetchJson<ReleaseResponse>(
                adminRoute(`/releases/${encodeURIComponent(id)}`),
                'Could not load the release',
                { cache: 'no-store' },
            ),
        ),
    'getRelease',
);

/**
 * GET /v2/admin/releases/platforms — the marketplace platforms a listing can be on, with the
 * field specs that drive the listing form.
 */
export const listPlatforms = query(
    (): Promise<ListingPlatform[]> =>
        guardSession(
            fetchJson<ListingPlatform[]>(
                adminRoute('/releases/platforms'),
                'Could not load the marketplaces',
                { cache: 'no-store' },
            ),
        ),
    'listPlatforms',
);

/**
 * GET /v2/admin/releases/projects/{slug}/listings — a project's marketplace listings in display
 * order. Cached per project.
 *
 * @throws {ApiError} With status 404 when no project has that slug.
 */
export const listListings = query(
    (slug: string): Promise<ReleaseListingDetail[]> =>
        guardSession(
            fetchJson<ReleaseListingDetail[]>(
                adminRoute(
                    `/releases/projects/${encodeURIComponent(slug)}/listings`,
                ),
                'Could not load the listings',
                { cache: 'no-store' },
            ),
        ),
    'listListings',
);
