// Identity of the business site, used for canonical URLs, Open Graph tags, and the sitemap.

/** The production origin of the business site; every canonical URL points here. */
export const SITE_ORIGIN = 'https://www.sedaia-designs.org';

export const SITE_NAME = 'Sedaia Designs';

/** A shared image for pages without one of their own that link previews can show. */
export interface ShareImage {
    /** Root-relative CDN path of a JPEG, PNG, or WebP image (link previews don't show AVIF) */
    path: string;
    alt: string;
    width?: number;
    height?: number;
}

/** The share image for pages without a suitable one of their own. */
export const DEFAULT_SHARE_IMAGE: ShareImage = {
    path: '/creations/2025/renders/birthday-overlook/preview.webp',
    alt: 'Birthday Overlook, a Minecraft style render by Sedaia Designs',
    width: 1920,
    height: 804,
};
