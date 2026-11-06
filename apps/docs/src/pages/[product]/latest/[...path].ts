import type { APIRoute } from 'astro';
import {
    getLatestVersion,
    getProduct,
    versionBasePath,
} from '~/lib/products.ts';

export const prerender = false;

// `/<product>/latest/<page>` opens <page> in the product's latest version (src/lib/products.ts).
// Temporary redirect, because "latest" moves with each release.
export const GET: APIRoute = ({ params, url }) => {
    const product = getProduct(params.product);
    const version = product && getLatestVersion(product);
    if (!product || !version) {
        return new Response(null, { status: 404 });
    }
    const page = params.path ? `${params.path.replace(/\/$/, '')}/` : '';
    const destination = new URL(
        `${versionBasePath(product, version)}${page}${url.search}`,
        url,
    );
    return Response.redirect(destination, 302);
};
