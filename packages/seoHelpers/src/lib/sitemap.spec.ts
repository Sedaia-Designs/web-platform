import { describe, expect, it } from 'vitest';
import { renderSitemap, siteOrigin, siteUrl } from './sitemap.js';

const origin = 'https://www.sedaia-designs.org';

describe('renderSitemap', () => {
    it('lists each path once as an absolute URL, sorted by path', () => {
        const xml = renderSitemap(origin, [
            { path: '/products' },
            { path: '/' },
            { path: '/products', priority: 0.1 },
        ]);

        expect(xml).toBe(
            [
                '<?xml version="1.0" encoding="UTF-8"?>',
                '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
                '  <url>\n    <loc>https://www.sedaia-designs.org/</loc>\n  </url>',
                '  <url>\n    <loc>https://www.sedaia-designs.org/products</loc>\n  </url>',
                '</urlset>',
                '',
            ].join('\n'),
        );
    });

    it('writes the optional fields', () => {
        const xml = renderSitemap(origin, [
            {
                path: '/contact',
                lastmod: '2026-11-05',
                changefreq: 'monthly',
                priority: 0.85,
            },
        ]);

        expect(xml).toContain('<lastmod>2026-11-05</lastmod>');
        expect(xml).toContain('<changefreq>monthly</changefreq>');
        expect(xml).toContain('<priority>0.85</priority>');
    });

    it('escapes XML special characters in URLs', () => {
        expect(renderSitemap(origin, [{ path: '/a?b=1&c=2' }])).toContain(
            '<loc>https://www.sedaia-designs.org/a?b=1&amp;c=2</loc>',
        );
    });

    it.each([
        [{ path: 'products' }, 'root-relative'],
        [{ path: '//evil.example/' }, 'root-relative'],
        [{ path: '/', lastmod: '11/05/2026' }, 'Invalid lastmod'],
        [{ path: '/', priority: 2 }, 'Invalid priority'],
    ])('rejects the malformed entry %o', (entry, message) => {
        expect(() => renderSitemap(origin, [entry])).toThrow(message);
    });
});

describe('siteOrigin', () => {
    it('accepts an origin with or without a trailing slash', () => {
        expect(siteOrigin('https://example.org/')).toBe('https://example.org');
    });

    it.each(['https://example.org/path', 'ftp://example.org', 'example.org'])(
        'rejects %s',
        (value) => {
            expect(() => siteOrigin(value)).toThrow();
        },
    );
});

describe('siteUrl', () => {
    it('joins the origin and path', () => {
        expect(siteUrl(origin, '/legal/terms')).toBe(
            'https://www.sedaia-designs.org/legal/terms',
        );
    });
});
