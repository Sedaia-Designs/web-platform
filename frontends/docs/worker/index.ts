// The docs site's Worker (wrangler.jsonc). It runs before the static files for every request
// (`run_worker_first`), because Cloudflare applies neither `_headers` nor `_redirects` to what a
// Worker returns. It:
//
// - passes `/v1/*` to `sedaia-api` over the service binding, as vercel.json's rewrite did;
// - redirects the old same-origin image, download and render paths to the asset CDN;
// - redirects `/<product>/latest/<page>` to that page in the product's latest version
//   (src/lib/products.ts);
// - serves the prerendered site, with the 404 page for anything else;
// - adds the security headers to every response.

import {
    getLatestVersion,
    getProduct,
    versionBasePath,
} from '../src/lib/products.ts';

/** A binding that answers requests: the static files, or another Worker. */
interface Service {
    fetch(request: Request): Promise<Response>;
}

/** The bindings and vars in wrangler.jsonc. */
export interface Env {
    /** The prerendered site; a path without a file gets `404.html` with a 404 status. */
    ASSETS: Service;
    /** The API Worker, `sedaia-api`. */
    API: Service;
    /** Origin of the asset CDN that the old same-origin asset paths redirect to. */
    ASSETS_ORIGIN: string;
}

/** Sent with every response, as vercel.json sent them. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
    'Content-Security-Policy': "frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
        'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
};

/** Old same-origin asset paths, now on the CDN, with the status vercel.json gave each. */
const CDN_REDIRECTS: { pattern: RegExp; status: 307 | 308 }[] = [
    { pattern: /^\/images\//, status: 307 },
    { pattern: /^\/downloads\//, status: 307 },
    { pattern: /^\/creations\/\d{4}\/./, status: 308 },
];

/** `/<product>/latest` and anything under it. */
const LATEST = /^\/([^/]+)\/latest(?:\/(.*))?$/;

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        return withSecurityHeaders(await route(request, env));
    },
};

async function route(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, search } = url;

    if (pathname.startsWith('/v1/')) {
        return env.API.fetch(request);
    }

    for (const { pattern, status } of CDN_REDIRECTS) {
        if (pattern.test(pathname)) {
            return redirect(`${env.ASSETS_ORIGIN}${pathname}${search}`, status);
        }
    }

    const latest = LATEST.exec(pathname);
    if (latest) {
        const location = latestLocation(latest[1], latest[2], url);
        // An unknown product, or one without versions, falls through to the 404 page
        if (location) return redirect(location, 302);
    }

    return env.ASSETS.fetch(request);
}

/**
 * Where `/<product>/latest/<page>` points: <page> in the product's latest version, keeping the
 * query. Temporary, because "latest" moves with each release.
 */
function latestLocation(
    productId: string,
    path: string | undefined,
    url: URL,
): string | null {
    const product = getProduct(productId);
    const version = product && getLatestVersion(product);
    if (!product || !version) return null;
    const page = path ? `${path.replace(/\/$/, '')}/` : '';
    return new URL(
        `${versionBasePath(product, version)}${page}${url.search}`,
        url,
    ).href;
}

function redirect(location: string, status: 302 | 307 | 308): Response {
    return new Response(null, { status, headers: { Location: location } });
}

function withSecurityHeaders(response: Response): Response {
    // A fetched response's headers can't be changed; a copy's can
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        // The API's own policy wins over the frame-ancestors-only one
        if (name === 'Content-Security-Policy' && copy.headers.has(name))
            continue;
        copy.headers.set(name, value);
    }
    return copy;
}
