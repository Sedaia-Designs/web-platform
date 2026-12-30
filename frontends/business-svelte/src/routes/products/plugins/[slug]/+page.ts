import { error } from '@sveltejs/kit';
import { getProduct, productsIn } from '#lib/content/products/index.ts';
import type { EntryGenerator, PageLoad } from './$types';

// Prerender one page per JSON file in src/lib/content/products/plugins/
export const entries: EntryGenerator = () =>
    productsIn('plugins').map(({ slug }) => ({ slug }));

export const load: PageLoad = ({ params }) => {
    const product = getProduct('plugins', params.slug);
    if (!product) error(404, 'Product not found');
    return { product };
};
