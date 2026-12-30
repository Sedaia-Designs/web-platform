// The Business site's Worker (wrangler.jsonc). It runs before the static files for every request
// (`run_worker_first`), because Cloudflare applies neither `_headers` nor `_redirects` to what a
// Worker returns. It:
//
// - sends the apex host to the canonical `www` origin;
// - passes the API's public routes (`/v1/*`, `/v2/creations/*`, `/v2/products/*` and the analytics
//   events endpoint) to `sedaia-api` over the service binding, caching what the API marks as
//   cacheable, and never `/v2/admin` or `/v2/ci`;
// - redirects the old same-origin image, download and render paths to the asset CDN, and the moved
//   pages of the old site (src/lib/legacy-redirects.ts);
// - serves the prerendered site, with the 404 page for anything else, moving each page's CSP from
//   its <meta> tag into a header with a fresh nonce, which Cloudflare puts on the scripts the zone
//   injects (Bot Fight Mode's JavaScript detections only read a nonce from a header);
// - adds the security headers to every response.
//
// The development proxy in vite.config.ts matches the API routes.

import { legacyRedirect } from '#lib/legacy-redirects.ts';

/** A binding that answers requests: the static files, or another Worker. */
interface Service {
    fetch(request: Request): Promise<Response>;
}

/** What the Worker uses of its execution context. */
export interface Context {
    waitUntil(promise: Promise<unknown>): void;
}

/** The bindings and vars in wrangler.jsonc. */
export interface Env {
    /** The prerendered site; a path without a file gets `404.html` with a 404 status. */
    ASSETS: Service;
    /** The API Worker, `sedaia-api`. */
    API: Service;
    /** Origin of the asset CDN that the old same-origin asset paths redirect to. */
    ASSETS_ORIGIN: string;
    /** The site's canonical origin, `https://www.sedaia-designs.org`. */
    CANONICAL_ORIGIN: string;
    /** Hosts that redirect to the canonical origin, such as the apex. */
    REDIRECT_HOSTS: string[];
}

/**
 * Sent with every response, as vercel.json sent them. Pages get their full policy from
 * `kit.csp` instead (see {@link withHeaderPolicy}); this one is for everything else.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
    // A <meta> policy can't carry frame-ancestors, so it is sent here on its own; policies combine
    'Content-Security-Policy': "frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
        'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
};

/** The API's public trees on the site's origin. `/v2/admin` and `/v2/ci` stay off it. */
const API_PREFIXES = ['/v1/', '/v2/creations/', '/v2/products/'];

/** Where `@sedaia/analytics` posts events; on this origin, so no CORS and the visitor's IP reaches the API's rate limit. */
const ANALYTICS_EVENTS_PATH = '/v2/analytics/events';

/**
 * Holds the API's `Cache-Control` (for browsers) on a cached copy, whose own `Cache-Control` is the
 * shared lifetime: the Cache API reads neither `CDN-Cache-Control` nor `stale-while-revalidate`.
 */
const BROWSER_CACHE_HEADER = 'X-Browser-Cache-Control';

/** Old same-origin asset paths, now on the CDN, with the status vercel.json gave each. */
const CDN_REDIRECTS: { pattern: RegExp; status: 307 | 308 }[] = [
    { pattern: /^\/images\//, status: 307 },
    { pattern: /^\/downloads\//, status: 307 },
    { pattern: /^\/creations\/\d{4}\//, status: 308 },
];

export default {
    async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
        return withSecurityHeaders(await route(request, env, ctx));
    },
};

async function route(
    request: Request,
    env: Env,
    ctx: Context,
): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, search } = url;

    if (env.REDIRECT_HOSTS.includes(url.hostname)) {
        return redirect(`${env.CANONICAL_ORIGIN}${pathname}${search}`, 308);
    }

    if (API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
        return fromApi(request, env, ctx);
    }
    if (pathname === ANALYTICS_EVENTS_PATH) {
        return env.API.fetch(request);
    }

    for (const { pattern, status } of CDN_REDIRECTS) {
        if (pattern.test(pathname)) {
            return redirect(`${env.ASSETS_ORIGIN}${pathname}${search}`, status);
        }
    }

    const moved = legacyRedirect(url);
    if (moved) return redirect(moved.location, moved.status);

    // Hashed build files may be revalidated; pages are rebuilt for each response (see
    // withHeaderPolicy), so they are always fetched whole, and a HEAD reads its headers off a GET
    if (
        !pathname.startsWith('/_app/') &&
        (request.method === 'GET' || request.method === 'HEAD')
    ) {
        const page = await env.ASSETS.fetch(wholeGet(request));
        if (page.headers.get('Content-Type')?.startsWith('text/html')) {
            const rebuilt = await withHeaderPolicy(page);
            return request.method === 'HEAD'
                ? new Response(null, rebuilt)
                : rebuilt;
        }
        if (request.method !== 'HEAD') return page;
    }
    const file = await env.ASSETS.fetch(request);
    // SvelteKit's hashed build files never change, so browsers may keep them
    if (pathname.startsWith('/_app/immutable/') && file.ok) {
        const copy = new Response(file.body, file);
        copy.headers.set(
            'Cache-Control',
            'public, max-age=31536000, immutable',
        );
        return copy;
    }
    return file;
}

/**
 * Passes a request to the API. A `GET` the API marks as cacheable (`CDN-Cache-Control`) is kept in
 * this data center's cache for that long, with the API's `Cache-Tag`, so the admin panel's purges
 * by tag reach it. A `HEAD` is answered from a cached `GET` when there is one.
 */
async function fromApi(
    request: Request,
    env: Env,
    ctx: Context,
): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return env.API.fetch(request);
    }

    const cache = defaultCache();
    const key = new Request(request.url, { method: 'GET' });
    const hit = await cache.match(key);
    if (hit) {
        return forBrowser(
            request.method === 'HEAD' ? new Response(null, hit) : hit,
        );
    }

    const response = await env.API.fetch(request);
    const sharedMaxAge = sharedMaxAgeOf(response);
    if (request.method === 'GET' && sharedMaxAge !== null) {
        const copy = new Response(response.clone().body, response);
        copy.headers.set(
            BROWSER_CACHE_HEADER,
            response.headers.get('Cache-Control') ?? '',
        );
        copy.headers.set('Cache-Control', `public, max-age=${sharedMaxAge}`);
        copy.headers.delete('CDN-Cache-Control');
        ctx.waitUntil(cache.put(key, copy));
    }
    return forBrowser(response);
}

/** The `<meta>` CSP that `kit.csp` writes into every prerendered page. */
const META_POLICY =
    /<meta http-equiv="content-security-policy" content="([^"]*)">/i;

/**
 * Moves a page's `<meta>` policy into a `Content-Security-Policy` header, adding `frame-ancestors`
 * (which a meta policy can't carry) and a nonce in `script-src` that Cloudflare adds to the scripts
 * it injects. The nonce is new for each response, so the page drops its validators: a browser
 * revalidating with a 304 would keep an old page under a new nonce.
 */
export async function withHeaderPolicy(page: Response): Promise<Response> {
    const html = await page.text();
    const headers = new Headers(page.headers);
    headers.delete('ETag');
    headers.delete('Last-Modified');
    headers.delete('Content-Length');

    const meta = META_POLICY.exec(html);
    if (!meta) {
        return new Response(html, { status: page.status, headers });
    }
    const nonce = createNonce();
    const directives = meta[1]
        .split(';')
        .map((directive) => directive.trim())
        .filter(Boolean)
        .map((directive) =>
            directive.startsWith('script-src ')
                ? `${directive} 'nonce-${nonce}'`
                : directive,
        );
    directives.push("frame-ancestors 'none'");
    headers.set('Content-Security-Policy', directives.join('; '));
    return new Response(html.replace(meta[0], ''), {
        status: page.status,
        headers,
    });
}

/** A request for the whole file: a GET without conditional or range headers. */
function wholeGet(request: Request): Request {
    const headers = new Headers(request.headers);
    for (const name of [
        'If-None-Match',
        'If-Modified-Since',
        'If-Range',
        'Range',
    ]) {
        headers.delete(name);
    }
    return new Request(request.url, { method: 'GET', headers });
}

/** 128 random bits, base64-encoded. */
function createNonce(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes));
}

/** The shared cache lifetime the API gave a response, or null when it may not be cached. */
function sharedMaxAgeOf(response: Response): number | null {
    if (response.status < 200 || response.status > 399) return null;
    if (response.headers.has('Set-Cookie')) return null;
    const value = response.headers.get('CDN-Cache-Control') ?? '';
    if (!/\bpublic\b/.test(value)) return null;
    const maxAge = /\bmax-age=(\d+)/.exec(value);
    return maxAge && Number(maxAge[1]) > 0 ? Number(maxAge[1]) : null;
}

/** A response as the browser gets it: its `Cache-Control`, without the shared-cache headers. */
function forBrowser(response: Response): Response {
    const copy = new Response(response.body, response);
    const browser = copy.headers.get(BROWSER_CACHE_HEADER);
    if (browser !== null) {
        if (browser) copy.headers.set('Cache-Control', browser);
        else copy.headers.delete('Cache-Control');
        copy.headers.delete(BROWSER_CACHE_HEADER);
    }
    copy.headers.delete('CDN-Cache-Control');
    copy.headers.delete('Cache-Tag');
    return copy;
}

function redirect(location: string, status: 307 | 308): Response {
    return new Response(null, { status, headers: { Location: location } });
}

function withSecurityHeaders(response: Response): Response {
    // A fetched response's headers can't be changed; a copy's can
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        // A page's full policy, and the API's own, win over the frame-ancestors-only one
        if (name === 'Content-Security-Policy' && copy.headers.has(name))
            continue;
        copy.headers.set(name, value);
    }
    return copy;
}

/** Cloudflare's `caches.default`, which the DOM's CacheStorage type doesn't declare. */
function defaultCache(): Cache {
    return (caches as unknown as { default: Cache }).default;
}
