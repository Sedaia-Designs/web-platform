import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { jsonResponse, redirectResponse, textResponse } from '~/lib/responses';
import {
    RELEASE_BODY_MAX_BYTES,
    RELEASE_BUILD_CONTENT_TYPES,
} from '~/v2/admin/constants';
import { uploadFinish } from '~/v2/admin/releases/schemas';
import {
    idempotencyKey,
    manifestCreate,
    manifestReplace,
} from '~/v2/ci/schemas';
import {
    CatalogErrorSchema,
    CiErrorResponseSchema,
    CiReleaseResponseSchema,
    CiWhoamiResponseSchema,
    ErrorResponseSchema,
    HealthResponseSchema,
    ProductBranchDocSchema,
    ProductCatalogSchema,
    ProductReleaseDocSchema,
    ReleaseResponseSchema,
    RenderCatalogEntrySchema,
} from './schemas.ts';

/**
 * The `/v2` OpenAPI document, served at {@link V2_OPENAPI_PATH} and committed as
 * `openapi-v2.json`, from which the docs app builds its `/api/v2/` reference.
 *
 * The `/v2` routes are plain Hono routes, so they are described here rather than with
 * `openapi()`: that keeps their own validation, error codes and audit entries as they are.
 * `openapi.test.ts` checks that every operation here matches a route the app serves. `/v2/admin`
 * and `/v2/analytics` are the admin panel's own and stay out of it.
 *
 * The registry is an `OpenAPIHono` that is never mounted, so none of this reaches the root app's
 * registry and the `/v1` document.
 */
const registry = new OpenAPIHono();

export const V2_OPENAPI_PATH = '/v2/openapi.json';

/** Tag names, shown as sidebar groups in the docs app. */
export const V2Tags = {
    HEALTH: 'Health',
    CREATIONS: 'Creations',
    PRODUCTS: 'Products',
    CI: 'CI publishing',
} as const;

const CI_KEY = 'ciApiKey';

registry.openAPIRegistry.registerComponent('securitySchemes', CI_KEY, {
    type: 'http',
    scheme: 'bearer',
    description:
        "A project's CI API key, `sedaia_ci_…`, made in the admin panel under the project's Settings → Keys and shown once. A `draft` key sends drafts; a `publish` key also publishes the drafts it sent.",
});

/** Registers one operation; `path` is the full `/v2/...` path, in OpenAPI's `{param}` form. */
function describe(route: Parameters<typeof createRoute>[0]) {
    registry.openAPIRegistry.registerPath(createRoute(route));
}

// region Errors
const catalogNotFound = jsonResponse(
    CatalogErrorSchema,
    'No such project, branch, version or build (`not_found`).',
);
const keyRefused = jsonResponse(
    ErrorResponseSchema,
    'No key, a malformed or unknown key, a wrong secret, or a key that is revoked, expired or below the scope the route needs. Always `{ "error": "invalid_key" }`, whatever the reason.',
);
const rateLimited = {
    ...jsonResponse(
        ErrorResponseSchema,
        'Too many requests: either too many refused keys from this IP, or too many calls with this key. Wait for `Retry-After` seconds.',
    ),
    headers: z.object({
        'Retry-After': z
            .string()
            .openapi({ description: 'Seconds to wait before trying again.' }),
    }),
};
const ciNotFound = jsonResponse(
    CiErrorResponseSchema,
    "`not_found`: the release isn't one this key created in its own project, or the key's project is gone.",
);
const ciBadRequest = jsonResponse(
    CiErrorResponseSchema,
    '`invalid_request`: the body or a header failed validation; `message` names the field.',
);
const ciTooLarge = jsonResponse(
    CiErrorResponseSchema,
    `\`invalid_request\`: the body is over ${RELEASE_BODY_MAX_BYTES / 1024} KiB.`,
);
const ciConflict = jsonResponse(
    CiErrorResponseSchema,
    'The release changed meanwhile (`stale_row`, `conflict`), or another request on it is running. Retry.',
);
const ciUpstream = jsonResponse(
    CiErrorResponseSchema,
    '`r2_error`: storage failed. Retry.',
);
// endregion

// region Parameters
const projectParam = z.string().openapi({
    description: 'The project slug.',
    example: 'blender-development',
});
const branchParam = z.string().openapi({
    description: 'The branch key.',
    example: 'beta',
});
const versionParam = z.string().openapi({
    description:
        "The version, with or without its branch's prefix: `1.0.0-beta.4` and `B1.0.0-beta.4` are the same release.",
    example: '1.0.0-beta.4',
});
const buildParam = z.string().openapi({
    description: 'The build key.',
    example: 'bundle',
});
const releaseIdParam = z.uuid().openapi({ description: 'The release id.' });
const buildIdParam = z.uuid().openapi({ description: 'The build id.' });
// endregion

// region Health
describe({
    method: 'get',
    path: '/v2/health',
    operationId: 'v2-get-health',
    tags: [V2Tags.HEALTH],
    summary: 'Check that the API is running.',
    description: 'Never cached, so it always reflects the running Worker.',
    responses: {
        200: jsonResponse(
            HealthResponseSchema,
            'The API is accepting requests.',
        ),
    },
});
// endregion

// region Creations
describe({
    method: 'get',
    path: '/v2/creations/renders',
    operationId: 'v2-list-renders',
    tags: [V2Tags.CREATIONS],
    summary: 'List every published render.',
    description:
        'Published, visible renders whose publish date has arrived, newest publish date first. Build an image URL by joining `https://assets.sedaia-designs.org/creations` with `imagePath`.',
    responses: {
        200: jsonResponse(
            z.array(RenderCatalogEntrySchema),
            'The renders, newest first.',
        ),
    },
});

describe({
    method: 'get',
    path: '/v2/creations/renders/latest/{n}',
    operationId: 'v2-list-latest-renders',
    tags: [V2Tags.CREATIONS],
    summary: 'List the newest renders.',
    request: {
        params: z.object({
            n: z.string().openapi({
                description:
                    'How many renders to return: a whole number, 0 or more.',
                example: '6',
            }),
        }),
    },
    responses: {
        200: jsonResponse(
            z.array(RenderCatalogEntrySchema),
            'Up to `n` renders, newest first.',
        ),
        400: jsonResponse(
            CatalogErrorSchema,
            '`invalid_request`: `n` is not a whole number of 0 or more.',
        ),
    },
});
// endregion

// region Products
describe({
    method: 'get',
    path: '/v2/products/{project}',
    operationId: 'v2-get-product-catalog',
    tags: [V2Tags.PRODUCTS],
    summary: "Get a project's release catalog.",
    description:
        "Every branch with its published releases, highest version first, and each release's builds in display order, plus the project's marketplace listings. Hidden releases, releases not yet due and releases being deleted are left out.",
    request: { params: z.object({ project: projectParam }) },
    responses: {
        200: jsonResponse(ProductCatalogSchema, "The project's catalog."),
        404: catalogNotFound,
    },
});

describe({
    method: 'get',
    path: '/v2/products/{project}/{branch}',
    operationId: 'v2-get-branch',
    tags: [V2Tags.PRODUCTS],
    summary: "Get one branch of a project's release catalog.",
    description:
        "The branch's prefix and description, with its published releases, highest version first, and each release's builds. The same branch the project's catalog lists.",
    request: {
        params: z.object({ project: projectParam, branch: branchParam }),
    },
    responses: {
        200: jsonResponse(ProductBranchDocSchema, 'The branch.'),
        404: catalogNotFound,
    },
});

describe({
    method: 'get',
    path: '/v2/products/{project}/{branch}/latest',
    operationId: 'v2-get-latest-release',
    tags: [V2Tags.PRODUCTS],
    summary: "Get a branch's latest release.",
    description:
        'The release labelled Latest, or else the highest version on the branch.',
    request: {
        params: z.object({ project: projectParam, branch: branchParam }),
    },
    responses: {
        200: jsonResponse(ProductReleaseDocSchema, 'The release.'),
        404: catalogNotFound,
    },
});

describe({
    method: 'get',
    path: '/v2/products/{project}/{branch}/major/{m}',
    operationId: 'v2-list-major-releases',
    tags: [V2Tags.PRODUCTS],
    summary: 'List the releases of one major version.',
    description:
        "The branch's published releases whose version starts with this major, highest version first, each with all of its builds. A major with no published releases is not found.",
    request: {
        params: z.object({
            project: projectParam,
            branch: branchParam,
            m: z.string().openapi({
                description:
                    "The major version, with or without its branch's prefix: `1` and `B1` are the same major.",
                example: '1',
            }),
        }),
    },
    responses: {
        200: jsonResponse(
            z.array(ProductReleaseDocSchema),
            'The releases, highest version first.',
        ),
        404: jsonResponse(
            CatalogErrorSchema,
            'No such project or branch, a malformed major, or a major with no published releases (`not_found`).',
        ),
    },
});

describe({
    method: 'get',
    path: '/v2/products/{project}/{branch}/{version}',
    operationId: 'v2-get-release',
    tags: [V2Tags.PRODUCTS],
    summary: 'Get a release by its version.',
    description:
        "The branch's release with this exact version, with or without the branch's prefix, and all of its builds.",
    request: {
        params: z.object({
            project: projectParam,
            branch: branchParam,
            version: versionParam,
        }),
    },
    responses: {
        200: jsonResponse(ProductReleaseDocSchema, 'The release.'),
        404: catalogNotFound,
    },
});

describe({
    method: 'get',
    path: '/v2/products/{project}/{branch}/{version}/{build}',
    operationId: 'v2-download-build',
    tags: [V2Tags.PRODUCTS],
    summary: "Download a build's file.",
    description:
        "Redirects to the file on `assets.sedaia-designs.org`. Compare the download against the `/sha` route's checksum.",
    request: {
        params: z.object({
            project: projectParam,
            branch: branchParam,
            version: versionParam,
            build: buildParam,
        }),
    },
    responses: {
        302: redirectResponse('The file on the asset CDN.'),
        404: catalogNotFound,
    },
});

describe({
    method: 'get',
    path: '/v2/products/{project}/{branch}/{version}/{build}/sha',
    operationId: 'v2-get-build-sha256',
    tags: [V2Tags.PRODUCTS],
    summary: "Get a build's SHA-256 checksum.",
    request: {
        params: z.object({
            project: projectParam,
            branch: branchParam,
            version: versionParam,
            build: buildParam,
        }),
    },
    responses: {
        200: textResponse("The file's SHA-256, lowercase hex."),
        404: catalogNotFound,
    },
});
// endregion

// region CI
const ciSecurity = [{ [CI_KEY]: [] }];

const manifestDescription = [
    'Each build is named by its key (`name`) and declares its file: `fileName`, `size` in bytes, `contentType` and lowercase hex `sha256`. Names and file names must be unique within the manifest. `changelog` and `notes` are Markdown.',
    '',
    `\`contentType\` is matched case-insensitively and must be one of ${RELEASE_BUILD_CONTENT_TYPES.map((t) => `\`${t}\``).join(', ')}.`,
].join('\n');

describe({
    method: 'get',
    path: '/v2/ci/whoami',
    operationId: 'v2-ci-whoami',
    tags: [V2Tags.CI],
    summary: 'Check the key and where its builds go.',
    description:
        "The key's name, scope and expiry, and its target: the project, the branches it may write, the latest release's build names and the file-name template. Call it first so a workflow can fail fast. Any scope.",
    security: ciSecurity,
    responses: {
        200: jsonResponse(CiWhoamiResponseSchema, 'The key and its target.'),
        401: keyRefused,
        404: ciNotFound,
        429: rateLimited,
    },
});

describe({
    method: 'post',
    path: '/v2/ci/releases',
    operationId: 'v2-ci-create-release',
    tags: [V2Tags.CI],
    summary: 'Create a draft release from a manifest.',
    description: [
        "Creates a draft on the key's project with the manifest's builds, and answers with a presigned upload for each. `PUT` each file to its `url` with its `headers`, then finish each upload.",
        '',
        "The branch must be one the key may write. The release is identified by project, branch and version: sending the same manifest again answers this key's own draft (200), with its builds made to match the manifest and a new upload for each build without a verified file, so a failed job can simply be rerun. Any other release at that version, or this key's once published or scheduled, is `409 release_exists`.",
        '',
        "The new draft takes its product name and license, and its builds' labels, from the branch's newest release.",
    ].join('\n'),
    security: ciSecurity,
    request: {
        headers: z.object({
            'Idempotency-Key': idempotencyKey.openapi({
                description:
                    'Identifies the run, e.g. `<repository>@<tag>`. Recorded with the release in the audit log.',
                example: 'blender-pycharm@v1.0.0-beta.4',
            }),
        }),
        body: {
            required: true,
            content: {
                'application/json': {
                    schema: manifestCreate.openapi('CiManifest', {
                        description: manifestDescription,
                    }),
                },
            },
        },
    },
    responses: {
        201: jsonResponse(CiReleaseResponseSchema, 'The draft was created.'),
        200: jsonResponse(
            CiReleaseResponseSchema,
            "This key's draft at that version already existed and was updated to match.",
        ),
        400: ciBadRequest,
        401: keyRefused,
        403: jsonResponse(
            CiErrorResponseSchema,
            "`branch_not_allowed`: the manifest's branch isn't one the key may write.",
        ),
        404: ciNotFound,
        409: jsonResponse(
            CiErrorResponseSchema,
            "`release_exists`: the version belongs to another release, or this key's release there is published or scheduled. Or `conflict`/`stale_row`: retry.",
        ),
        413: ciTooLarge,
        429: rateLimited,
        502: ciUpstream,
    },
});

describe({
    method: 'put',
    path: '/v2/ci/releases/{id}',
    operationId: 'v2-ci-replace-release',
    tags: [V2Tags.CI],
    summary: "Replace a draft's changelog, notes and builds.",
    description:
        "Builds are matched by name: new names are added, missing ones removed, and a build whose file changed loses its verified file. Answers with an upload for each build without a verified file. Only this key's own drafts.",
    security: ciSecurity,
    request: {
        params: z.object({ id: releaseIdParam }),
        body: {
            required: true,
            content: {
                'application/json': {
                    schema: manifestReplace.openapi('CiManifestReplace', {
                        description: manifestDescription,
                    }),
                },
            },
        },
    },
    responses: {
        200: jsonResponse(CiReleaseResponseSchema, 'The draft as replaced.'),
        400: ciBadRequest,
        401: keyRefused,
        404: ciNotFound,
        409: ciConflict,
        413: ciTooLarge,
        429: rateLimited,
        502: ciUpstream,
    },
});

describe({
    method: 'get',
    path: '/v2/ci/releases/{id}',
    operationId: 'v2-ci-get-release',
    tags: [V2Tags.CI],
    summary: 'Get a release this key created.',
    description:
        'In any state: draft, scheduled, published, hidden or being deleted.',
    security: ciSecurity,
    request: { params: z.object({ id: releaseIdParam }) },
    responses: {
        200: jsonResponse(ReleaseResponseSchema, 'The release.'),
        401: keyRefused,
        404: ciNotFound,
        429: rateLimited,
    },
});

describe({
    method: 'post',
    path: '/v2/ci/releases/{id}/builds/{buildId}/upload/finish',
    operationId: 'v2-ci-finish-upload',
    tags: [V2Tags.CI],
    summary: "Verify a build's uploaded file.",
    description:
        'Call it after the `PUT` to the upload URL. Checks the stored file against the size and SHA-256 the manifest declared, and marks the build as having a verified file.',
    security: ciSecurity,
    request: {
        params: z.object({ id: releaseIdParam, buildId: buildIdParam }),
        body: {
            required: true,
            content: {
                'application/json': {
                    schema: uploadFinish.openapi('CiUploadFinish', {
                        description: 'The `uploadId` from the upload.',
                    }),
                },
            },
        },
    },
    responses: {
        200: jsonResponse(
            ReleaseResponseSchema,
            'The release, with the build verified.',
        ),
        400: ciBadRequest,
        401: keyRefused,
        404: ciNotFound,
        409: ciConflict,
        413: ciTooLarge,
        422: jsonResponse(
            CiErrorResponseSchema,
            "`object_missing`: nothing was uploaded. `size_mismatch` or `hash_mismatch`: the file isn't the one declared; `expected` and `actual` say how.",
        ),
        429: rateLimited,
        502: ciUpstream,
    },
});

describe({
    method: 'post',
    path: '/v2/ci/releases/{id}/publish',
    operationId: 'v2-ci-publish-release',
    tags: [V2Tags.CI],
    summary: 'Publish a draft this key created.',
    description:
        "Publishes the draft today once every build has a verified file, as the panel does, and refreshes the project's public catalog. Takes no body and never sets labels. Needs a `publish` key.",
    security: ciSecurity,
    request: { params: z.object({ id: releaseIdParam }) },
    responses: {
        200: jsonResponse(ReleaseResponseSchema, 'The published release.'),
        401: keyRefused,
        404: ciNotFound,
        409: jsonResponse(
            CiErrorResponseSchema,
            "`not_publishable`: a build has no verified file (`builds` lists them). `object_exists`: a file's CDN path is taken (`paths`). Or `conflict`/`stale_row`: retry.",
        ),
        429: rateLimited,
        502: ciUpstream,
    },
});
// endregion

/** The `/v2` OpenAPI 3.1 document. Its text is rendered on the docs app's `/api/v2/` pages. */
export function v2OpenApiDocument(): ReturnType<
    OpenAPIHono['getOpenAPI31Document']
> {
    return registry.getOpenAPI31Document({
        openapi: '3.1.0',
        info: {
            title: 'Sedaia API v2',
            version: '2.0.0',
            description: [
                'The second version of the Sedaia API: public catalogs for Sedaia Designs products and creations, and the routes CI workflows publish releases with.',
                '',
                'Every path is under `/v2`. `/v2` will replace `/v1`, which stays for download links already shared; the catalogs here read the tables the admin panel publishes to, so a render or release published in the panel appears here first.',
                '',
                "The catalog routes need no authentication. Successful responses send `Cache-Control: public, max-age=60` and a `CDN-Cache-Control` that lets the CDN keep them longer; publishing in the panel or from CI refreshes them, so a change shows within about a minute. Download routes answer `302 Found` with a `Location` on `assets.sedaia-designs.org`, and the matching `/sha` routes return the file's SHA-256 as plain text. Their errors are `{ code, message }`.",
                '',
                "The CI routes need a project's CI API key as a bearer token, and are not for browsers: they send no CORS headers. Their errors are `{ code, message }` with the codes listed on each route, except a refused key or a rate limit, which are `{ error }`.",
                '',
                'Browsers may call the catalog routes cross-origin only from Sedaia sites (`sedaia-designs.org`, `sakura-sedaia.com`, their `dev.` subdomains and `docs.sedaia-designs.org`) and their local development servers.',
            ].join('\n'),
        },
        servers: [
            {
                url: 'https://api.sedaia-designs.org',
                description: 'Production',
            },
        ],
        tags: [
            { name: V2Tags.HEALTH, description: 'Service status.' },
            {
                name: V2Tags.CREATIONS,
                description:
                    'Published renders, with the location of each image on the asset CDN.',
            },
            {
                name: V2Tags.PRODUCTS,
                description:
                    'Release catalogs and downloads for every project: Sakura Character Rig, Blender Development and the rest.',
            },
            {
                name: V2Tags.CI,
                description: [
                    "Publish a release from a CI workflow with a project's API key:",
                    '',
                    '1. `GET /v2/ci/whoami` to check the key and its target.',
                    '2. `POST /v2/ci/releases` with the manifest and an `Idempotency-Key`. It answers with a presigned upload for each build.',
                    "3. `PUT` each file to its upload `url`, with the upload's `headers`.",
                    '4. `POST /v2/ci/releases/{id}/builds/{buildId}/upload/finish` with each `uploadId`.',
                    '5. With a `publish` key, `POST /v2/ci/releases/{id}/publish`. With a `draft` key, publish it from the admin panel.',
                    '',
                    'A key acts only on releases it created in its own project; any other release id is `404 not_found`. Every write is recorded in the admin audit log under the key.',
                ].join('\n'),
            },
        ],
    });
}
