import { describe, expect, test } from 'vitest';
import { businessRedirect } from './business-redirect.ts';

const at = (path: string) =>
    businessRedirect(
        new URL(path, 'https://www.sakura-sedaia.com'),
        'https://www.sedaia-designs.org',
    );

describe('businessRedirect', () => {
    test('sends other pages to the same path on the business site', () => {
        expect(at('/products')).toBe('https://www.sedaia-designs.org/products');
        expect(at('/legal/privacy')).toBe(
            'https://www.sedaia-designs.org/legal/privacy',
        );
    });

    test('keeps the query string', () => {
        expect(
            at('/products/sakura-character-rig?branch=beta&version=B8.0.0'),
        ).toBe(
            'https://www.sedaia-designs.org/products/sakura-character-rig?branch=beta&version=B8.0.0',
        );
    });

    test("leaves SvelteKit's and Vercel's own files alone", () => {
        expect(at('/_app/immutable/entry/start.js')).toBeNull();
        expect(at('/_app/version.json')).toBeNull();
        // Web Analytics, which 404s when it isn't enabled
        expect(at('/_vercel/insights/script.js')).toBeNull();
    });

    test('defaults to the business site of this deployment', () => {
        // Tests build for the local deployment
        expect(businessRedirect(new URL('http://localhost:3003/contact'))).toBe(
            'http://localhost:3002/contact',
        );
    });
});
