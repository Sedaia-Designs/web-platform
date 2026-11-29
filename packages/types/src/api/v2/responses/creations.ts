/**
 * One published render in the portfolio gallery: each item of `GET /v2/creations/renders`, read
 * from the `creation_render_catalog` view. Hidden, deleted and not-yet-due renders are left out.
 */
export interface RenderCatalogEntry {
    id: string;
    /** URL-safe identifier; also the last segment of basePath. */
    slug: string;
    /** Title shown in the gallery. */
    displayName: string;
    /** `YYYY-MM-DD`. */
    publishDate: string;
    /**
     * Folder of the render on the asset CDN, relative to
     * `https://assets.sedaia-designs.org/creations`, e.g. `/2020/renders/andreas-actavious/`.
     */
    basePath: string;
    /** File name of the full-resolution image inside basePath. */
    originalImage: string;
    /** basePath joined with originalImage. */
    imagePath: string;
    /** Pixel size of the full-resolution image. */
    imageWidth: number;
    imageHeight: number;
    /** Alt text for the image; the display name when none was written. */
    imageAlt: string;
    description: string;
    tags: string[];
    mature: boolean;
    /** ISO time the image was uploaded. */
    uploadTimestamp: string;
}
