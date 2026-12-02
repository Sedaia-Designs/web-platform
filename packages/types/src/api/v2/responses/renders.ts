/**
 * One `creation_renders` row, hidden or not: the body of `GET /v2/admin/renders/{id}`, and each
 * item of `GET /v2/admin/renders`.
 */
export interface RenderResponse {
    id: string;
    slug: string;
    displayName: string;
    /** `YYYY-MM-DD`, or `null` while the render is unpublished. */
    publishDate: string | null;
    /** `/<year>/renders/<slug>/`, or `null` while the render is unpublished. */
    basePath: string | null;
    originalImage: string;
    description: string;
    imageWidth: number;
    imageHeight: number;
    /** `null` when the render falls back to its display name. */
    imageAlt: string | null;
    tags: string[];
    /** ISO time the image was uploaded. */
    uploadTimestamp: string;
    /**
     * ISO time a preview or thumbnail was last stored, which versions their URLs, or `null` when
     * none has been. Storing one leaves `updatedAt` alone.
     */
    variantsUpdatedAt: string | null;
    /** ISO time the row last changed; send it back with an edit for optimistic locking. */
    updatedAt: string;
    hidden: boolean;
    mature: boolean;
    /**
     * ISO time a deleted render's files and row are removed, or `null` while it isn't deleted.
     * Until then it can be restored.
     */
    deleteAfter: string | null;
}

/** What R2 holds at one of a render's file keys. */
export interface RenderStoredFile {
    /** Its size in bytes. */
    bytes: number;
    /** The content type it was stored with, or `null` without one. */
    contentType: string | null;
    /** ISO time it was stored. */
    uploaded: string;
    /** Its pixel size, read from its header, or `null` when the header couldn't be read. */
    width: number | null;
    height: number | null;
}

/** One of a render's files: where it belongs in R2, and what's there, or `null` when it's missing. */
export interface RenderFile {
    key: string;
    stored: RenderStoredFile | null;
}

/**
 * The body of `GET /v2/admin/renders/{id}/files`: a render's image, preview and thumbnail, in
 * staging while it's unpublished, or in its CDN folder once it's published.
 */
export interface RenderFilesResponse {
    location: 'staging' | 'cdn';
    image: RenderFile;
    preview: RenderFile;
    thumbnail: RenderFile;
}
