import { Bytes } from '@neondatabase/serverless';

/**
 * Typescript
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
