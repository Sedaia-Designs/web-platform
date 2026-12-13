import type {
    BlenderArchive,
    BlenderFields,
    BlenderSnapshot,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';
import type { PlatformDefinition } from './platform.js';

const ORIGIN = 'https://extensions.blender.org';

/** The whole public listing, current versions only. */
export const BLENDER_EXTENSIONS_API_URL = `${ORIGIN}/api/v1/extensions/`;

// region Fields and snapshot
const osPlatform = z.string().regex(/^[a-z]+-[a-z0-9]+$/);

export const blenderFieldsSchema = z.strictObject({
    extensionId: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_]+$/),
    platform: osPlatform.optional(),
}) satisfies z.ZodType<BlenderFields>;

const blenderArchiveSchema = z.strictObject({
    version: z.string(),
    archiveUrl: z.url(),
    archiveSize: z.number().int().nonnegative(),
    archiveHash: z.string(),
    platforms: z.array(osPlatform),
}) satisfies z.ZodType<BlenderArchive>;

export const blenderSnapshotSchema = z.strictObject({
    pageUrl: z.url(),
    name: z.string(),
    tagline: z.string(),
    type: z.string(),
    blenderVersionMin: z.string(),
    blenderVersionMax: z.string().nullable(),
    license: z.array(z.string()),
    permissions: z.record(z.string(), z.string()).nullable(),
    tags: z.array(z.string()),
    blocked: z.boolean(),
    archives: z.array(blenderArchiveSchema).min(1),
}) satisfies z.ZodType<BlenderSnapshot>;
// endregion

// region Platform response
/** One row of the listing: one per extension, or one per OS build. */
export const blenderExtensionRowSchema = z.object({
    id: z.string(),
    name: z.string(),
    version: z.string(),
    tagline: z.string(),
    archive_hash: z.string(),
    archive_size: z.number().int(),
    archive_url: z.url(),
    type: z.string(),
    blender_version_min: z.string(),
    blender_version_max: z.string().optional(),
    website: z.url(),
    license: z.array(z.string()).optional(),
    permissions: z.record(z.string(), z.string()).optional(),
    platforms: z.array(z.string()).optional(),
    tags: z.array(z.string()).optional(),
});

/**
 * `GET /api/v1/extensions/`. Rows are checked one by one in `blenderSnapshot`, so one odd row
 * from another extension doesn't fail the whole sync.
 */
export const blenderExtensionsResponseSchema = z.object({
    blocklist: z.array(z.unknown()),
    data: z.array(z.unknown()),
});

export type BlenderExtensionsResponse = z.output<
    typeof blenderExtensionsResponseSchema
>;
// endregion

// region Rules
/**
 * Builds a listing's snapshot from the whole listing, or null when the extension isn't in it, or
 * has no archive for the listing's OS. Throws when a matching row doesn't parse.
 */
export function blenderSnapshot(
    fields: BlenderFields,
    response: BlenderExtensionsResponse,
): BlenderSnapshot | null {
    const rows = response.data
        .filter(
            (row) =>
                typeof row === 'object' &&
                row !== null &&
                'id' in row &&
                row.id === fields.extensionId,
        )
        .map((row) => blenderExtensionRowSchema.parse(row))
        .filter(
            (row) =>
                !fields.platform ||
                !row.platforms?.length ||
                row.platforms.includes(fields.platform),
        );
    const [first] = rows;
    if (!first) return null;

    return {
        pageUrl: first.website,
        name: first.name,
        tagline: first.tagline,
        type: first.type,
        blenderVersionMin: first.blender_version_min,
        blenderVersionMax: first.blender_version_max ?? null,
        license: first.license ?? [],
        permissions: first.permissions ?? null,
        tags: first.tags ?? [],
        blocked: response.blocklist.includes(fields.extensionId),
        archives: rows.map((row) => ({
            version: row.version,
            archiveUrl: row.archive_url,
            archiveSize: row.archive_size,
            archiveHash: row.archive_hash,
            platforms: row.platforms ?? [],
        })),
    };
}

/**
 * The link Blender installs from when it's dragged into the window, as the platform's own
 * "Drag and Drop into Blender" control builds it.
 */
export function blenderDragUrl(
    archive: Pick<BlenderArchive, 'archiveUrl'>,
    blenderVersionMin: string,
): string {
    const url = new URL(archive.archiveUrl);
    url.searchParams.set('repository', '/api/v1/extensions/');
    url.searchParams.set('blender_version_min', blenderVersionMin);
    return url.toString();
}
// endregion

export const blenderExtensions: PlatformDefinition<
    'blender-extensions',
    typeof blenderFieldsSchema,
    typeof blenderSnapshotSchema
> = {
    key: 'blender-extensions',
    name: 'Blender Extensions',
    domain: `${ORIGIN}/`,
    fields: blenderFieldsSchema,
    fieldSpecs: {
        extensionId: {
            label: 'Extension id',
            help: 'The id in the blender_manifest.toml; case matters.',
            placeholder: 'Sakura_Rig_GUI',
            kind: 'text',
            required: true,
        },
        platform: {
            label: 'OS build',
            help: 'Only for an extension published per OS. Left empty, every build is kept.',
            placeholder: 'windows-x64',
            kind: 'text',
            required: false,
        },
    },
    snapshot: blenderSnapshotSchema,
    embedOrigins: [],
    identity: (fields) => fields.extensionId,
    pageUrl: (_fields, snapshot) => snapshot?.pageUrl ?? `${ORIGIN}/`,
    state: (snapshot) => (snapshot.blocked ? 'unavailable' : 'live'),
};
