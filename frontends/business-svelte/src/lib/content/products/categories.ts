// The product categories, each a `src/routes/products/<category>/[slug]` route. Kept apart from
// index.ts, which loads the product files through Vite, so the site's Worker can import them.

export const productCategories = ['plugins', 'assets'] as const;
export type ProductCategory = (typeof productCategories)[number];
