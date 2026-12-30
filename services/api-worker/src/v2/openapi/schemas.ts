import { z } from '@hono/zod-openapi';
import {
    blenderFieldsSchema,
    blenderSnapshotSchema,
    jetBrainsFieldsSchema,
    jetBrainsSnapshotSchema,
} from '@sedaia/lib';
import type {
    ErrorResponse,
    HealthResponse,
    ProductCatalog,
    ProductListing,
    RenderCatalogEntry,
} from '@sedaia/types/api/v2/responses';
import type {
    CiTarget,
    ReleaseBuild,
    ReleaseResponse,
} from '~/v2/admin/releases/types';
import {
    ProductBranchSchema,
    ProductBuildSchema,
    ProductListingVersionSchema,
    ProductReleaseSchema,
} from '~/v2/products/schemas';
import type {
    CiErrorResponse,
    CiReleaseResponse,
    CiUpload,
    CiWhoamiResponse,
} from '~/v2/ci/types';

/*
 * Response schemas for the `/v2` OpenAPI document. They describe what the routes answer; the
 * routes don't validate their answers against them. Each `satisfies` checks a schema against the
 * route's own response type, so a type change that the document doesn't follow fails the
 * typecheck. The names given with `.openapi()` are the document's component names.
 */

// region Shared
export const HealthResponseSchema = z
    .object({
        message: z
            .string()
            .openapi({ description: 'Always `ok` when the API answers.' }),
    })
    .openapi('HealthResponse') satisfies z.ZodType<HealthResponse>;

/** A refused key (401), a rate limit (429) or an oversized body (413 on some routes). */
export const ErrorResponseSchema = z
    .object({
        error: z.string().openapi({
            description:
                'What went wrong, e.g. `invalid_key` or `Too many requests`.',
        }),
    })
    .openapi('ErrorResponse') satisfies z.ZodType<ErrorResponse>;

/** The `{ code, message }` error of the catalog routes (404, and 400 for a bad count). */
export const CatalogErrorSchema = z
    .object({
        code: z.enum(['invalid_request', 'not_found', 'internal_error']),
        message: z.string(),
    })
    .openapi('CatalogError');
// endregion

// region Creations
export const RenderCatalogEntrySchema = z
    .object({
        id: z.string().openapi({ format: 'uuid' }),
        slug: z.string().openapi({
            description:
                'URL-safe identifier; also the last segment of `basePath`.',
        }),
        displayName: z
            .string()
            .openapi({ description: 'Title shown in the gallery.' }),
        publishDate: z.string().openapi({ format: 'date' }),
        basePath: z.string().openapi({
            description:
                'Folder of the render on the asset CDN, relative to `https://assets.sedaia-designs.org/creations`.',
            example: '/2020/renders/andreas-actavious/',
        }),
        originalImage: z.string().openapi({
            description:
                'File name of the full-resolution image inside `basePath`.',
        }),
        imagePath: z.string().openapi({
            description: '`basePath` joined with `originalImage`.',
        }),
        imageWidth: z.number().int().openapi({
            description: 'Width of the full-resolution image, in pixels.',
        }),
        imageHeight: z.number().int().openapi({
            description: 'Height of the full-resolution image, in pixels.',
        }),
        imageAlt: z.string().openapi({
            description:
                'Alt text for the image; the display name when none was written.',
        }),
        description: z.string(),
        tags: z.array(z.string()),
        mature: z.boolean(),
        uploadTimestamp: z.string().openapi({
            format: 'date-time',
            description: 'When the image was uploaded.',
        }),
    })
    .openapi('RenderCatalogEntry') satisfies z.ZodType<RenderCatalogEntry>;
// endregion

// region Products
const listingCommon = {
    name: z.string().openapi({
        description: "The platform's name, e.g. `JetBrains Marketplace`.",
    }),
    domain: z.string().openapi({
        description:
            "The platform's home page, e.g. `https://plugins.jetbrains.com/`.",
    }),
};

/** A listing that has synced: it has a snapshot and a page URL. */
function syncedListing<
    P extends string,
    F extends z.ZodType,
    S extends z.ZodType,
>(platform: P, fields: F, snapshot: S) {
    return z.object({
        ...listingCommon,
        platform: z.literal(platform),
        fields,
        state: z.enum(['live', 'pending', 'unavailable']),
        pageUrl: z.string(),
        snapshot,
    });
}

/** A listing whose sync failed or found nothing: its snapshot and page URL may be missing. */
function unsyncedListing<
    P extends string,
    F extends z.ZodType,
    S extends z.ZodType,
>(platform: P, fields: F, snapshot: S) {
    return z.object({
        ...listingCommon,
        platform: z.literal(platform),
        fields,
        state: z.enum(['missing', 'error']),
        pageUrl: z.string().nullable(),
        snapshot: snapshot.nullable(),
    });
}

export const ProductListingSchema = z
    .union([
        syncedListing(
            'jetbrains-marketplace',
            jetBrainsFieldsSchema,
            jetBrainsSnapshotSchema,
        ),
        unsyncedListing(
            'jetbrains-marketplace',
            jetBrainsFieldsSchema,
            jetBrainsSnapshotSchema,
        ),
        syncedListing(
            'blender-extensions',
            blenderFieldsSchema,
            blenderSnapshotSchema,
        ),
        unsyncedListing(
            'blender-extensions',
            blenderFieldsSchema,
            blenderSnapshotSchema,
        ),
    ])
    .openapi('ProductListing', {
        description:
            'Where else the project can be installed from. A `live`, `pending` or `unavailable` listing has synced, so it has a snapshot and a page URL; a `missing` or `error` one may have neither. A `pending` listing has no install link yet.',
    }) satisfies z.ZodType<ProductListing>;

const ProductBuildDocSchema = ProductBuildSchema.openapi('ProductBuild');
const ProductListingVersionDocSchema = ProductListingVersionSchema.openapi(
    'ProductListingVersion',
);

export const ProductReleaseDocSchema = ProductReleaseSchema.extend({
    listingVersions: z.array(ProductListingVersionDocSchema),
    builds: z.array(ProductBuildDocSchema),
}).openapi('ProductRelease');

export const ProductBranchDocSchema = ProductBranchSchema.extend({
    releases: z.array(ProductReleaseDocSchema),
}).openapi('ProductBranch');

export const ProductCatalogSchema = z
    .object({
        slug: z.string(),
        name: z.string(),
        targetSoftware: z.string().nullable().openapi({
            description:
                'Software the releases are for, e.g. `Blender`; names the `requiresVersion` field.',
        }),
        repositoryUrl: z.string().nullable(),
        branches: z.array(ProductBranchDocSchema),
        listings: z.array(ProductListingSchema),
    })
    .openapi('ProductCatalog') satisfies z.ZodType<ProductCatalog>;
// endregion

// region CI
const isoDateTime = () => z.string().openapi({ format: 'date-time' });

export const CiTargetSchema = z
    .object({
        project: z.string().openapi({ description: "The key's project slug." }),
        branches: z
            .array(z.object({ key: z.string(), prefix: z.string() }))
            .openapi({
                description:
                    "The branches the key may write, in display order: the key's own, or all of the project's.",
            }),
        fileNameTemplate: z.string().nullable(),
        builds: z
            .array(
                z.object({
                    name: z
                        .string()
                        .openapi({ description: "The build's key." }),
                    label: z.string(),
                    fileName: z.string(),
                }),
            )
            .openapi({
                description:
                    "The builds of the project's latest release on the allowed branches; empty if none.",
            }),
    })
    .openapi('CiTarget') satisfies z.ZodType<CiTarget>;

export const CiWhoamiResponseSchema = z
    .object({
        name: z.string(),
        scope: z.enum(['draft', 'publish']),
        expiresAt: isoDateTime(),
        target: CiTargetSchema.nullable(),
    })
    .openapi('CiWhoamiResponse') satisfies z.ZodType<CiWhoamiResponse>;

const ReleaseBuildSchema = z
    .object({
        id: z.string().openapi({ format: 'uuid' }),
        buildKey: z.string(),
        label: z.string(),
        fileName: z.string(),
        sizeBytes: z.number().int().nullable(),
        uploaded: z.boolean(),
        published: z.boolean(),
        deleteAfter: isoDateTime().nullable(),
        notes: z.string().nullable(),
        sha256: z.string().nullable().openapi({
            description: 'Lowercase hex; null until an upload is verified.',
        }),
        contentType: z.string().nullable(),
        uploadedAt: isoDateTime().nullable(),
        cdnPath: z.string().nullable().openapi({
            description:
                'The CDN path without `downloads/`; null until published.',
        }),
        publishedAt: isoDateTime().nullable(),
        updatedAt: isoDateTime(),
    })
    .openapi('ReleaseBuild') satisfies z.ZodType<ReleaseBuild>;

export const ReleaseResponseSchema = z
    .object({
        id: z.string().openapi({ format: 'uuid' }),
        projectSlug: z.string(),
        branchKey: z.string(),
        version: z.string().openapi({
            description: 'Version without the branch prefix, e.g. `7.4.1`.',
        }),
        displayVersion: z.string().openapi({ example: 'R7.4.1' }),
        major: z.string().openapi({ example: 'R7' }),
        state: z.enum([
            'draft',
            'scheduled',
            'published',
            'hidden',
            'deleting',
        ]),
        publishDate: z.string().nullable().openapi({
            format: 'date',
            description: 'Null for a draft.',
        }),
        undated: z.boolean(),
        hidden: z.boolean(),
        labels: z.array(z.enum(['latest', 'recommended', 'lts', 'deprecated'])),
        listingVersions: z.array(
            z.object({
                listingId: z.string().openapi({ format: 'uuid' }),
                version: z.string(),
            }),
        ),
        builds: z.array(ReleaseBuildSchema),
        createdByApiKey: z
            .object({
                id: z.string().openapi({ format: 'uuid' }),
                name: z.string(),
                scope: z.enum(['draft', 'publish']),
            })
            .nullable(),
        updatedAt: isoDateTime(),
        deleteAfter: isoDateTime().nullable(),
        productName: z.string().nullable().openapi({
            description: "Null: the project's name.",
        }),
        requiresVersion: z.string().nullable(),
        requiresVersionBasis: z
            .enum(['stated', 'current at release'])
            .nullable(),
        license: z.string().nullable(),
        changelog: z.string().openapi({
            description: 'The changelog as one Markdown document.',
        }),
        notes: z.string(),
        gitTag: z.string(),
        createdAt: isoDateTime(),
    })
    .openapi('Release') satisfies z.ZodType<ReleaseResponse>;

const CiUploadSchema = z
    .object({
        buildId: z.string().openapi({ format: 'uuid' }),
        name: z.string().openapi({
            description: "The build's key, as the manifest named it.",
        }),
        uploadId: z.string().openapi({
            format: 'uuid',
            description:
                'Sent back to `POST /v2/ci/releases/{id}/builds/{buildId}/upload/finish`.',
        }),
        url: z.string().openapi({
            description: 'A presigned URL to `PUT` the file to.',
        }),
        method: z.literal('PUT'),
        headers: z
            .object({ 'Content-Type': z.string() })
            .openapi({ description: 'Headers the `PUT` must carry.' }),
        expiresAt: isoDateTime().openapi({
            description:
                'When the URL stops working; a `PUT` already started keeps going.',
        }),
    })
    .openapi('CiUpload') satisfies z.ZodType<CiUpload>;

export const CiReleaseResponseSchema = z
    .object({
        release: ReleaseResponseSchema,
        uploads: z.array(CiUploadSchema).openapi({
            description: 'One upload for each build without a verified file.',
        }),
    })
    .openapi('CiReleaseResponse') satisfies z.ZodType<CiReleaseResponse>;

export const CiErrorResponseSchema = z
    .object({
        code: z.enum([
            'invalid_request',
            'not_found',
            'stale_row',
            'conflict',
            'name_taken',
            'not_publishable',
            'object_exists',
            'object_missing',
            'file_changed',
            'listing_not_found',
            'unknown_channels',
            'xml_id_mismatch',
            'size_mismatch',
            'hash_mismatch',
            'r2_error',
            'internal_error',
            'release_exists',
            'branch_not_allowed',
        ]),
        message: z.string().openapi({
            description:
                'Human-readable explanation. Do not parse it; it can change.',
        }),
        builds: z.array(z.string()).optional().openapi({
            description:
                'For `not_publishable`: the keys of the builds without a verified file; for `file_changed`, the build whose file changed.',
        }),
        paths: z.array(z.string()).optional().openapi({
            description:
                'For `object_exists`: the CDN paths (without `downloads/`) already taken.',
        }),
        expected: z.union([z.string(), z.number()]).optional().openapi({
            description:
                'For `size_mismatch` and `hash_mismatch`: what the upload declared.',
        }),
        actual: z.union([z.string(), z.number()]).optional().openapi({
            description:
                'For `size_mismatch` and `hash_mismatch`: what was stored.',
        }),
    })
    .openapi('CiError') satisfies z.ZodType<CiErrorResponse>;
// endregion
