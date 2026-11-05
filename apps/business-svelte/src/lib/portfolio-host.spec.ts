import { describe, expect, it } from 'vitest';
import { portfolioReroute } from './portfolio-host.ts';

describe('portfolioReroute', () => {
    it.each([
        'https://sakura-sedaia.com/',
        'https://www.sakura-sedaia.com/',
        'https://dev.sakura-sedaia.com/?ref=card',
        'http://portfolio.localhost:3002/',
    ])('serves the portfolio as the home page of %s', (href) => {
        expect(portfolioReroute(new URL(href))).toBe('/portfolio');
    });

    it('leaves other pages on the personal domain unchanged', () => {
        expect(
            portfolioReroute(new URL('https://www.sakura-sedaia.com/contact')),
        ).toBeUndefined();
    });

    it.each([
        'https://www.sedaia-designs.org/',
        'https://dev.sedaia-designs.org/',
        'http://localhost:3002/',
    ])('keeps the business home page on %s', (href) => {
        expect(portfolioReroute(new URL(href))).toBeUndefined();
    });
});
