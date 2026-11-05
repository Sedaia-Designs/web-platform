import { describe, expect, it } from 'vitest';
import { CDN_ORIGIN, cdnUrl } from './cdn.ts';

describe('cdnUrl', () => {
    it('prefixes a root-relative path with the CDN origin', () => {
        expect(cdnUrl('/images/headers/about-preview.avif')).toBe(
            'https://assets.sedaia-designs.org/images/headers/about-preview.avif',
        );
    });

    it('serves from a host allowed by the public asset rules', () => {
        expect(new URL(CDN_ORIGIN).hostname).toMatch(/\.sedaia-designs\.org$/);
    });

    it.each([
        'images/a.avif',
        '//evil.example/a.avif',
        'https://assets.sedaia-designs.org/a.avif',
    ])('rejects %s, which is not a root-relative path', (path) => {
        expect(() => cdnUrl(path)).toThrow('root-relative');
    });
});
