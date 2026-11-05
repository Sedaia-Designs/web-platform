// Builds the Open Graph (https://ogp.me) and Twitter card `<meta>` tags for a page, as plain
// attribute objects that any framework can render, e.g. `<meta {...tag} />` in Svelte.

export interface OpenGraphImage {
    /** Absolute URL. Use JPEG, PNG, or WebP: link previews don't reliably support AVIF. */
    url: string;
    /** Describes the image for screen readers */
    alt: string;
    width?: number;
    height?: number;
}

export interface OpenGraphPage {
    /** Page title, without the site name */
    title: string;
    description: string;
    /** Absolute canonical URL of the page */
    url: string;
    siteName: string;
    image?: OpenGraphImage;
    /** `website` by default; product and article pages may use `article` */
    type?: 'website' | 'article' | 'profile';
    /** Defaults to `en_US` */
    locale?: string;
}

/** A `<meta>` element's attributes: `property` for Open Graph, `name` for Twitter. */
export type MetaTag =
    { property: string; content: string } | { name: string; content: string };

const unsupportedImagePattern = /\.avif(?:[?#]|$)/i;

const requireAbsoluteUrl = (value: string, field: string) => {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Error(`${field} must be an absolute http(s) URL: ${value}`);
    }
};

/**
 * The Open Graph and Twitter card tags for a page. Throws when a URL is not absolute or the image
 * is AVIF, since link previews would silently show no image.
 */
export function openGraphTags(page: OpenGraphPage): MetaTag[] {
    requireAbsoluteUrl(page.url, 'url');

    const tags: MetaTag[] = [
        { property: 'og:type', content: page.type ?? 'website' },
        { property: 'og:site_name', content: page.siteName },
        { property: 'og:locale', content: page.locale ?? 'en_US' },
        { property: 'og:title', content: page.title },
        { property: 'og:description', content: page.description },
        { property: 'og:url', content: page.url },
        {
            name: 'twitter:card',
            content: page.image ? 'summary_large_image' : 'summary',
        },
        { name: 'twitter:title', content: page.title },
        { name: 'twitter:description', content: page.description },
    ];

    const { image } = page;
    if (image) {
        requireAbsoluteUrl(image.url, 'image.url');
        if (unsupportedImagePattern.test(image.url)) {
            throw new Error(
                `Open Graph images can't be AVIF; use JPEG, PNG, or WebP: ${image.url}`,
            );
        }
        tags.push(
            { property: 'og:image', content: image.url },
            { property: 'og:image:alt', content: image.alt },
        );
        if (image.width !== undefined) {
            tags.push({
                property: 'og:image:width',
                content: String(image.width),
            });
        }
        if (image.height !== undefined) {
            tags.push({
                property: 'og:image:height',
                content: String(image.height),
            });
        }
        tags.push(
            { name: 'twitter:image', content: image.url },
            { name: 'twitter:image:alt', content: image.alt },
        );
    }

    return tags;
}
