/** One render in the portfolio gallery. */
export interface RenderCatalogEntry {
    /** URL-safe identifier; also the last segment of basePath. */
    slug: string;
    /** Title shown in the gallery. */
    displayName: string;
    /** ISO date. */
    publishDate: string;
    /**
     * Folder of the render on the asset CDN, relative to
     * `https://assets.sedaia-designs.org/creations`. Starts with the publish year and
     * ends with a slash, e.g. `/2020/renders/andreas-actavious/`.
     */
    basePath: string;
    /** File name of the full-resolution image inside basePath. */
    originalImage: string;
    /** basePath joined with originalImage. */
    imagePath: string;
    description: string;
    tags: string[];
    /** ISO time the image was uploaded. */
    uploadTimestamp: string;
    /** Lowercase hex SHA-256 of the original image. */
    contentHash: string;
}
