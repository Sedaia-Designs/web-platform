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
