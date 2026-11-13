import { describe, expect, it } from 'vitest';
import { anchorTargetRel, isExternalHref } from './href.ts';

describe('isExternalHref', () => {
    it('matches absolute and protocol-relative URLs only', () => {
        expect(isExternalHref('https://example.com')).toBe(true);
        expect(isExternalHref('HTTP://example.com')).toBe(true);
        expect(isExternalHref('//example.com')).toBe(true);
        expect(isExternalHref('/about')).toBe(false);
        expect(isExternalHref('mailto:someone@example.com')).toBe(false);
        expect(isExternalHref('#top')).toBe(false);
    });
});

describe('anchorTargetRel', () => {
    it('opens external links in a new tab without an opener', () => {
        expect(anchorTargetRel({ href: 'https://example.com' })).toEqual({
            target: '_blank',
            rel: 'noopener noreferrer',
        });
    });

    it('leaves internal links in the same tab', () => {
        expect(anchorTargetRel({ href: '/about' })).toEqual({
            target: undefined,
            rel: undefined,
        });
    });

    it('lets explicit values override the defaults', () => {
        expect(
            anchorTargetRel({ href: 'https://example.com', external: false }),
        ).toEqual({ target: undefined, rel: undefined });
        expect(
            anchorTargetRel({ href: '/file.pdf', target: '_blank' }),
        ).toEqual({ target: '_blank', rel: 'noopener noreferrer' });
        expect(
            anchorTargetRel({ href: 'https://example.com', rel: 'me' }),
        ).toEqual({ target: '_blank', rel: 'me' });
    });
});
