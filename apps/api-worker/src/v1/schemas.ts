import { z } from '@hono/zod-openapi';

/*
 * Response schemas for /v1. Catalog rows from the database are parsed through them, which
 * drops unknown keys (so adding a column to a view does not change the API) and fills
 * optional fields with explicit nulls or defaults, as the Ktor API's JSON encoder did.
 * The frontends rely on those explicit nulls. Key order follows each schema.
 */

// Documented, not enforced: a malformed checksum in the database should not fail the catalog.
const sha256 = z.string().openapi({
    description: 'Lowercase hex SHA-256 of the archive.',
    pattern: '^[0-9a-f]{64}$',
});

const date = z
    .string()
    .nullable()
    .default(null)
    .openapi({ format: 'date', description: 'Release date.' });

export const HealthResponseSchema = z
    .object({
        status: z
            .string()
            .openapi({ description: 'Always `ok` when the API answers.' }),
    })
    .openapi('HealthResponse', { description: 'Service status.' });

// Sakura Character Rig

export const SacrBuildSchema = z
    .object({
        buildKey: z.string().openapi({
            description:
                'Build identifier used in download paths, e.g. `Standard`, `Lite` or `Pack`.',
        }),
        label: z.string().openapi({ description: 'Name shown to readers.' }),
        fileName: z.string(),
        path: z.string().openapi({
            description:
                'Path of the archive under `https://assets.sedaia-designs.org/downloads/`, ' +
                'e.g. `blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Lite.zip`.',
        }),
        sizeBytes: z
            .number()
            .int()
            .openapi({ description: 'Archive size in bytes.' }),
        sha256,
        notes: z.string().nullable().default(null),
    })
    .openapi('SacrBuild', {
        description: 'One downloadable build of a SACR release.',
    });

export const SacrReleaseSchema = z
    .object({
        version: z.string().openapi({
            description:
                'Branch letter (`R`, `B` or `C`) followed by the semantic version, e.g. `R7.4.1`.',
        }),
        date,
        blenderVersion: z.string().nullable().default(null).openapi({
            description: 'Blender version the release targets, e.g. `5.0`.',
        }),
        blenderVersionBasis: z
            .string()
            .nullable()
            .default(null)
            .openapi({
                description:
                    'How blenderVersion was determined: `stated` in the release, or the Blender version ' +
                    '`current at release`. Present exactly when blenderVersion is.',
            }),
        changelogRef: z.string().nullable().default(null).openapi({
            description: 'Version the changelog is filed under, e.g. `7.4.1`.',
        }),
        changelog: z
            .record(z.string(), z.string())
            .nullable()
            .default(null)
            .openapi({
                description:
                    'Changelog sections, such as `Added` or `Fixed`, each mapped to a Markdown list.',
            }),
        builds: z
            .array(SacrBuildSchema)
            .default([])
            .openapi({ description: 'Downloadable builds, in display order.' }),
    })
    .openapi('SacrRelease', {
        description: 'One SACR release and its builds.',
    });

export const SacrBranchSchema = z
    .object({
        description: z.string(),
        versions: z
            .array(SacrReleaseSchema)
            .default([])
            .openapi({ description: 'Releases on the branch, newest first.' }),
    })
    .openapi('SacrBranch', {
        description: 'A release channel and its releases.',
    });

export const SacrCatalogSchema = z
    .object({
        name: z.string(),
        software: z
            .string()
            .openapi({ description: 'Host application of the product.' }),
        branches: z.record(z.string(), SacrBranchSchema).openapi({
            description: 'Branches keyed by `release`, `beta` or `canary`.',
        }),
    })
    .openapi('SacrCatalogResponse', {
        description: 'Every SACR branch with its releases and builds.',
    });

export type SacrRelease = z.infer<typeof SacrReleaseSchema>;
export type SacrCatalog = z.infer<typeof SacrCatalogSchema>;

// Blender Development

export const BlenderDevelopmentArtifactSchema = z
    .object({
        version: z.string().openapi({
            description:
                'Semantic version with a `beta.N` or `SNAPSHOT` pre-release label, e.g. `1.0.0-beta.3`.',
        }),
        fileName: z.string(),
        path: z.string().openapi({
            description:
                'Path of the archive under `https://assets.sedaia-designs.org/downloads/`.',
        }),
        date,
        size: z.string().nullable().default(null).openapi({
            description: 'Archive size for display, e.g. `3.5 MB`.',
        }),
        sizeBytes: z
            .number()
            .int()
            .openapi({ description: 'Archive size in bytes.' }),
        sha256,
        notes: z
            .string()
            .nullable()
            .default(null)
            .openapi({ description: 'Release notes.' }),
        license: z.string().nullable().default(null),
        branch: z.string().openapi({ description: '`beta` or `canary`.' }),
        major: z.string().openapi({
            description:
                'Major version with its branch letter: `B` for beta, `C` for canary.',
        }),
    })
    .openapi('BlenderDevelopmentArtifact', {
        description: 'One downloadable Blender Dev plugin archive.',
    });

export const BlenderDevelopmentCatalogSchema = z
    .object({
        name: z.string().default('Blender Development'),
        branches: z
            .record(
                z.string(),
                z.record(z.string(), z.array(BlenderDevelopmentArtifactSchema)),
            )
            .openapi({
                description:
                    'Branch (`beta` or `canary`) mapped to major version (e.g. `B1`) mapped to its artifacts.',
            }),
    })
    .openapi('BlenderDevelopmentCatalogResponse', {
        description:
            'Every Blender Dev artifact, grouped by branch and then by major version.',
    });

export type BlenderDevelopmentArtifact = z.infer<
    typeof BlenderDevelopmentArtifactSchema
>;
export type BlenderDevelopmentCatalog = z.infer<
    typeof BlenderDevelopmentCatalogSchema
>;

// Creations

export const RenderCatalogEntrySchema = z
    .object({
        slug: z.string().openapi({
            description:
                'URL-safe identifier; also the last segment of basePath.',
        }),
        displayName: z
            .string()
            .openapi({ description: 'Title shown in the gallery.' }),
        publishDate: z.string().openapi({ format: 'date' }),
        basePath: z.string().openapi({
            description:
                'Folder of the render on the asset CDN, relative to `https://assets.sedaia-designs.org/creations`. ' +
                'Starts with the publish year and ends with a slash, e.g. `/2020/renders/andreas-actavious/`.',
        }),
        originalImage: z.string().openapi({
            description:
                'File name of the full-resolution image inside basePath.',
        }),
        imagePath: z
            .string()
            .openapi({ description: 'basePath joined with originalImage.' }),
        description: z.string(),
        tags: z.array(z.string()),
        uploadTimestamp: z.string().openapi({
            format: 'date-time',
            description: 'When the image was uploaded.',
        }),
        contentHash: z.string().openapi({
            description: 'Lowercase hex SHA-256 of the original image.',
            pattern: '^[0-9a-f]{64}$',
        }),
    })
    .openapi('RenderCatalogEntry', {
        description: 'One render in the portfolio gallery.',
    });

export type RenderCatalogEntry = z.infer<typeof RenderCatalogEntrySchema>;
