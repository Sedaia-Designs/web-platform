import type { RenderCatalogEntry } from '@sedaia/types/api/v2/responses';
import { z } from 'zod';

/** One item of the `creation_render_catalog` view, as `GET /v2/creations/renders` serves it. */
export const RenderCatalogEntrySchema = z.object({
    id: z.string(),
    slug: z.string(),
    displayName: z.string(),
    publishDate: z.string(),
    basePath: z.string(),
    originalImage: z.string(),
    imagePath: z.string(),
    imageWidth: z.number().int(),
    imageHeight: z.number().int(),
    imageAlt: z.string(),
    description: z.string(),
    tags: z.array(z.string()),
    mature: z.boolean(),
    uploadTimestamp: z.string(),
}) satisfies z.ZodType<RenderCatalogEntry>;
