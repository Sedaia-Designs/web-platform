import { error } from '@sveltejs/kit';
import { getProduct, productsIn } from '#lib/content/products/index.ts';
import type { EntryGenerator, PageLoad } from './$types';

// Prerender one page per JSON file in src/lib/content/products/assets/
export const entries: EntryGenerator = () =>
    productsIn('assets').map(({ slug }) => ({ slug }));

export const load: PageLoad = ({ params }) => {
    const product = getProduct('assets', params.slug);
    if (!product) error(404, 'Product not found');
    return { product };
};
