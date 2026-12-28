// Product page content. Each product is one JSON file at `./<category>/<slug>.json`, and its
// page is served at `/products/<category>/<slug>`. Add a product by adding a file; the category
// must have a matching `src/routes/products/<category>/[slug]` route.

import type { DownloadSource } from '#lib/api/products.ts';

/** A run of inline text, optionally emphasized or linked. */
export type InlineText =
    string | { text: string; strong?: boolean; href?: string };

/** One paragraph or list item: plain text, or a sequence of inline runs. */
export type RichText = string | InlineText[];

export interface ProductImage {
    /** Root-relative CDN path, e.g. `/images/headers/...` */
    src: string;
    /** Caption naming what the image shows, displayed in the page header */
    credit: string;
}

/** Shape of a product JSON file. */
export interface ProductContent {
    /** Short name used in listings and the document title */
    name: string;
    /** Heading shown in the page header */
    pageTitle: string;
    tagline: string;
    /** Listing label, e.g. "Developer tool" */
    kind: string;
    /** One-sentence listing description */
    description: string;
    headerImage: ProductImage;
    summary: { heading: string; body: RichText[] };
    features: { title: string; description: string }[];
    /** Numbered `steps`, free-form `body` paragraphs, or both */
    gettingStarted: { heading: string; steps?: RichText[]; body?: RichText[] };
    documentation: RichText[];
    downloads?: {
        source: DownloadSource;
        heading: string;
        /** Header of the table column naming the selected build or file */
        buildColumn: string;
        /** Show versions with their branch prefix, e.g. `R7.4.1` rather than `7.4.1` */
        prefixedVersions?: boolean;
    };
    /** Source repository URL; adds a Repository button to the header */
    repository?: string;
    issues?: { href: string; label: string };
}

export const productCategories = ['plugins', 'assets'] as const;
export type ProductCategory = (typeof productCategories)[number];

export interface Product extends ProductContent {
    category: ProductCategory;
    slug: string;
    href: string;
}

const modules = import.meta.glob<ProductContent>('./*/*.json', {
    eager: true,
    import: 'default',
});

const isCategory = (value: string): value is ProductCategory =>
    (productCategories as readonly string[]).includes(value);

export const products: readonly Product[] = Object.entries(modules)
    .map(([path, content]) => {
        const match = /^\.\/([^/]+)\/([^/]+)\.json$/.exec(path);
        if (!match || !isCategory(match[1])) {
            throw new Error(
                `Product content file ${path} is not in a known category folder`,
            );
        }
        const [, category, slug] = match;
        return {
            ...content,
            category,
            slug,
            href: `/products/${category}/${slug}`,
        };
    })
    .sort((left, right) => left.name.localeCompare(right.name));

export const productsIn = (category: ProductCategory) =>
    products.filter((product) => product.category === category);

export const getProduct = (category: ProductCategory, slug: string) =>
    products.find(
        (product) => product.category === category && product.slug === slug,
    );
