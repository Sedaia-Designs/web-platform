import { Bytes } from '@neondatabase/serverless';

/**
 * Represents an image asset prepared for rendering, publication, and cataloging.
 *
 * A RenderImage record contains identifying metadata, publication and upload timing,
 * storage path information, descriptive content, tag data, and integrity information
 * for the original image resource.
 */
export type RenderImage = {
    slug: string;
    displayName: string;
    publishDate: Date;
    basePath: string;
    originalImage: string;
    description: string;
    tags: JSON;
    uploadTimestamp: Date;
    contentHash: Bytes;
};
