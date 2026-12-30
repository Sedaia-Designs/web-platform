import { describe, expect, test } from 'vitest';
import { products } from '#lib/content/products/index.ts';
import { legacyRedirect, legacyRedirects } from './legacy-redirects.ts';

const at = (path: string) =>
    legacyRedirect(new URL(path, 'https://example.org'));

describe('legacyRedirect', () => {
    test('maps moved pages and keeps their query string', () => {
        expect(
            at('/products/sakura-character-rig?branch=beta&version=B8.0.0'),
        ).toEqual({
            status: 308,
            location:
                '/products/assets/sakura-character-rig?branch=beta&version=B8.0.0',
        });
        expect(at('/terms-and-conditions/')).toEqual({
            status: 308,
            location: '/legal/terms',
        });
    });

    test('sends the portfolio to its own site', () => {
        // Tests build for the local deployment
        expect(at('/portfolio/')).toEqual({
            status: 308,
            location: 'http://localhost:3003/',
        });
    });

    test('sends product category segments to the product index temporarily', () => {
        for (const segment of ['plugins', 'assets', 'apps']) {
            const expected = { status: 307, location: '/products' };
            expect(at(`/products/${segment}`)).toEqual(expected);
            expect(at(`/products/${segment}/`)).toEqual(expected);
        }
    });

    test('leaves current pages alone', () => {
        expect(at('/products')).toBeNull();
        expect(at('/products/plugins/blender-development')).toBeNull();
        expect(at('/')).toBeNull();
    });

    test('points product redirects at existing product pages', () => {
        const productPages = new Set(products.map(({ href }) => href));
        for (const target of Object.values(legacyRedirects)) {
            if (target.startsWith('/products/')) {
                expect(productPages).toContain(target);
            }
        }
    });
});
