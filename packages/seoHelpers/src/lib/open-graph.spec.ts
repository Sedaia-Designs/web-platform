import { describe, expect, it } from 'vitest';
import { openGraphTags } from './open-graph.js';

const page = {
    title: 'Contact me',
    description: 'Questions or commissions?',
    url: 'https://www.sedaia-designs.org/contact',
    siteName: 'Sedaia Designs',
};

describe('openGraphTags', () => {
    it('builds the page tags with a summary card when there is no image', () => {
        expect(openGraphTags(page)).toEqual([
            { property: 'og:type', content: 'website' },
            { property: 'og:site_name', content: 'Sedaia Designs' },
            { property: 'og:locale', content: 'en_US' },
            { property: 'og:title', content: 'Contact me' },
            {
                property: 'og:description',
                content: 'Questions or commissions?',
            },
            {
                property: 'og:url',
                content: 'https://www.sedaia-designs.org/contact',
            },
            { name: 'twitter:card', content: 'summary' },
            { name: 'twitter:title', content: 'Contact me' },
            {
                name: 'twitter:description',
                content: 'Questions or commissions?',
            },
        ]);
    });

    it('adds the image tags and a large card for an image', () => {
        const tags = openGraphTags({
            ...page,
            image: {
                url: 'https://assets.sedaia-designs.org/a/preview.webp',
                alt: 'A render',
                width: 1920,
                height: 1080,
            },
        });

        expect(tags).toContainEqual({
            name: 'twitter:card',
            content: 'summary_large_image',
        });
        expect(tags).toContainEqual({
            property: 'og:image',
            content: 'https://assets.sedaia-designs.org/a/preview.webp',
        });
        expect(tags).toContainEqual({
            property: 'og:image:width',
            content: '1920',
        });
        expect(tags).toContainEqual({
            name: 'twitter:image:alt',
            content: 'A render',
        });
    });

    it('rejects a relative page URL', () => {
        expect(() => openGraphTags({ ...page, url: '/contact' })).toThrow();
    });

    it('rejects an AVIF image, which link previews do not show', () => {
        expect(() =>
            openGraphTags({
                ...page,
                image: {
                    url: 'https://assets.sedaia-designs.org/a/header.avif',
                    alt: 'Header',
                },
            }),
        ).toThrow('AVIF');
    });
});
