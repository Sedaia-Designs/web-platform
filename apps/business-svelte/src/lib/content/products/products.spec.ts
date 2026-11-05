import { expect, test } from 'vitest';
import { getProduct, products } from './index.ts';

test('loads every product JSON file with its route derived from its path', () => {
    expect(products.map((product) => product.href)).toEqual([
        '/products/plugins/blender-development',
        '/products/assets/sakura-character-rig',
    ]);
    expect(
        getProduct('plugins', 'blender-development')?.downloads?.source,
    ).toBe('blender-development');
    expect(getProduct('plugins', 'sakura-character-rig')).toBeUndefined();
});

test('every product has the content its page renders', () => {
    for (const product of products) {
        expect(product.name, product.href).toBeTruthy();
        expect(product.pageTitle, product.href).toBeTruthy();
        expect(product.headerImage.src, product.href).toMatch(/^\//);
        expect(product.summary.body.length, product.href).toBeGreaterThan(0);
        expect(
            (product.gettingStarted.steps?.length ?? 0) +
                (product.gettingStarted.body?.length ?? 0),
            product.href,
        ).toBeGreaterThan(0);
    }
});
