import { describe, expect, it } from 'vitest';

import { resolveCdnPath } from '../util/resolve-cdn-path.js';

describe('resolveCdnPath', () => {
    it.each([
        ['images/example.webp', '/images/example.webp'],
        ['/images/example.webp', '/images/example.webp'],
        [
            'https://assets.sedaia-designs.org/images/example.webp',
            '/images/example.webp',
        ],
        [undefined, ''],
    ])('normalizes %s to %s', (src, expected) => {
        expect(resolveCdnPath(src)).toBe(expected);
    });
});
