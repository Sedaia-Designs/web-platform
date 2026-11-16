import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../env.ts';
import { publicCacheHeaders } from './cache-headers.ts';

/**
 * OpenAPI tag names. The documentation app shows each tag as a sidebar group, so the names
 * are written for readers. Pass them in `createRoute({ tags: [ApiTags.X] })`.
 *
 * Operation IDs are kebab-case and stable: the documentation app uses them as page URLs
 * (`/api/operations/<id>/`), and generated clients use them as function names.
 */
export const ApiTags = {
    HEALTH: 'Health',
    SACR: 'Sakura Character Rig',
    BLENDER_DEV: 'Blender Dev',
    CREATIONS: 'Creations',
} as const;

export const OPENAPI_PATH = '/v1/openapi.json';

/**
 * Serves the OpenAPI 3.1 document built from every route registered with `openapi()`.
 * Its description, servers and tag descriptions are rendered on the documentation app's
 * API reference pages, so keep them accurate for API consumers.
 */
export function registerOpenApiDocument(app: OpenAPIHono<AppEnv>) {
    app.use(OPENAPI_PATH, publicCacheHeaders());
    app.doc31(OPENAPI_PATH, {
        openapi: '3.1.0',
        info: {
            title: 'Sedaia API',
            version: '1.0.0',
            description: [
                'Public, read-only catalogs for Sedaia Designs products and creations. No authentication is required.',
                '',
                'Every path is versioned under `/v1`. Successful catalog, download and document responses send',
                '`Cache-Control: public, max-age=60` and a `CDN-Cache-Control` that lets the CDN reuse them for five',
                'minutes and serve them stale for up to a day while it refreshes them, so a newly published release can',
                'take several minutes to appear. `/v1/health` and error responses are never cached.',
                '',
                'Download routes answer `302 Found` with a `Location` on `assets.sedaia-designs.org`; the',
                "matching `/sha` routes return the archive's SHA-256 checksum as plain text.",
                '',
                'Errors use one JSON shape, `ErrorResponse`, whose `code` is one of `invalid_request` (400),',
                '`not_found` (404), `internal_error` (500), `not_implemented` (501) or `upstream_error` (502).',
                '',
                'Browsers may call the API cross-origin only from Sedaia sites (`sedaia-designs.org`,',
                '`sakura-sedaia.com`, their `dev.` subdomains and `docs.sedaia-designs.org`) and their local',
                'development servers.',
            ].join('\n'),
        },
        servers: [
            {
                url: 'https://api.sedaia-designs.org',
                description: 'Production',
            },
        ],
        tags: [
            { name: ApiTags.HEALTH, description: 'Service status.' },
            {
                name: ApiTags.SACR,
                description:
                    'Releases and downloads of the Sakura Character Rig (SACR) on the `release`, `beta` and `canary` branches.',
            },
            {
                name: ApiTags.BLENDER_DEV,
                description:
                    'Releases and downloads of the Blender Development (Blender Dev) PyCharm plugin on the `beta` and `canary` branches.',
            },
            {
                name: ApiTags.CREATIONS,
                description:
                    'Published renders, with the location of each image on the asset CDN.',
            },
        ],
    });
}
