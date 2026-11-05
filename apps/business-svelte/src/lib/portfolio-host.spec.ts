import { describe, expect, it } from 'vitest';
import {
    businessOrigin,
    portfolioHosts,
    portfolioReroute,
} from './portfolio-host.ts';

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

describe('businessOrigin', () => {
    it.each([
        ['https://sakura-sedaia.com/', 'https://www.sedaia-designs.org'],
        ['https://www.sakura-sedaia.com/', 'https://www.sedaia-designs.org'],
        ['https://dev.sakura-sedaia.com/', 'https://dev.sedaia-designs.org'],
        ['http://portfolio.localhost:3002/', 'http://localhost:3002'],
    ])('sends the navbar on %s to %s', (href, origin) => {
        expect(businessOrigin(new URL(href))).toBe(origin);
    });

    it('covers every portfolio host', () => {
        for (const host of portfolioHosts) {
            expect(businessOrigin(new URL(`https://${host}/`))).not.toBe('');
        }
    });

    it.each([
        'https://dev.sedaia-designs.org/portfolio',
        'http://localhost:3002/portfolio',
    ])('keeps links relative on the business host %s', (href) => {
        expect(businessOrigin(new URL(href))).toBe('');
    });
});
