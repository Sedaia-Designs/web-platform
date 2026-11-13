import { describe, expect, it } from 'vitest';
import { isActiveRoute } from './subroutes.ts';

describe('isActiveRoute', () => {
    it('matches a route and its descendants', () => {
        expect(isActiveRoute('/products', '/products')).toBe(true);
        expect(isActiveRoute('/products/', '/products')).toBe(true);
        expect(
            isActiveRoute('/products/plugins/blender-development', '/products'),
        ).toBe(true);
    });

    it('matches the home route only on the home page', () => {
        expect(isActiveRoute('/', '/')).toBe(true);
        expect(isActiveRoute('/contact', '/')).toBe(false);
        expect(isActiveRoute('/contact/', '/')).toBe(false);
    });

    it('does not match routes that only share a prefix', () => {
        expect(isActiveRoute('/products-archive', '/products')).toBe(false);
        expect(isActiveRoute('/legal/products', '/products')).toBe(false);
    });
});
