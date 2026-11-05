// Renders a sitemap (https://www.sitemaps.org/protocol.html) from a list of page paths.

export type ChangeFrequency =
    'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';

export interface SitemapEntry {
    /** Root-relative page path, e.g. `/products` */
    path: string;
    /** When the page last changed, as a W3C date (`2026-11-05`) or date-time */
    lastmod?: string;
    changefreq?: ChangeFrequency;
    /** Priority relative to the site's other pages, from 0 to 1 */
    priority?: number;
}

const w3cDatePattern =
    /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

const escapeXml = (value: string) =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

/**
 * The origin of a site's canonical URLs, e.g. `https://www.sedaia-designs.org`. Throws when the
 * value is not an http(s) origin without a path, query, or fragment.
 */
export function siteOrigin(origin: string): string {
    const url = new URL(origin);
    if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.origin !== origin.replace(/\/$/, '')
    ) {
        throw new Error(`Not a site origin: ${origin}`);
    }
    return url.origin;
}

/** The absolute URL of a root-relative path on a site. */
export function siteUrl(origin: string, path: string): string {
    if (!path.startsWith('/') || path.startsWith('//')) {
        throw new Error(`Sitemap paths must be root-relative: ${path}`);
    }
    return `${siteOrigin(origin)}${path}`;
}

/**
 * Renders the sitemap XML for pages on `origin`. Entries are sorted by path and duplicates are
 * removed (the first entry for a path wins). Throws on a malformed path, date, or priority, so a
 * bad entry fails the build instead of publishing an invalid sitemap.
 */
export function renderSitemap(
    origin: string,
    entries: readonly SitemapEntry[],
): string {
    const byPath = new Map<string, SitemapEntry>();
    for (const entry of entries) {
        if (!byPath.has(entry.path)) byPath.set(entry.path, entry);
    }

    const urls = [...byPath.values()]
        .sort((left, right) => (left.path < right.path ? -1 : 1))
        .map((entry) => {
            const fields = [
                `<loc>${escapeXml(siteUrl(origin, entry.path))}</loc>`,
            ];
            if (entry.lastmod !== undefined) {
                if (!w3cDatePattern.test(entry.lastmod)) {
                    throw new Error(
                        `Invalid lastmod for ${entry.path}: ${entry.lastmod}`,
                    );
                }
                fields.push(`<lastmod>${entry.lastmod}</lastmod>`);
            }
            if (entry.changefreq !== undefined) {
                fields.push(`<changefreq>${entry.changefreq}</changefreq>`);
            }
            if (entry.priority !== undefined) {
                if (
                    !Number.isFinite(entry.priority) ||
                    entry.priority < 0 ||
                    entry.priority > 1
                ) {
                    throw new Error(
                        `Invalid priority for ${entry.path}: ${entry.priority}`,
                    );
                }
                fields.push(`<priority>${entry.priority}</priority>`);
            }
            return `  <url>\n    ${fields.join('\n    ')}\n  </url>`;
        });

    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls,
        '</urlset>',
        '',
    ].join('\n');
}
