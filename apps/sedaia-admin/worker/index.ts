/** A binding that answers requests: the static files, or another Worker. */
interface Service {
    fetch(request: Request): Promise<Response>;
}

/** The bindings and vars in wrangler.jsonc. */
export interface Env {
    /** The built panel, falling back to `index.html`. */
    ASSETS: Service;
    /** The API Worker, `sedaia-api`. */
    API: Service;
    ASSETS_ORIGIN: string;
}

/**
 * Headers for what is passed through, which `public/_headers` doesn't cover. These are data and
 * images on the panel's origin, so opened as a page they may load and run nothing.
 */
const PROXY_HEADERS = {
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
};

/** The request headers the CDN needs. Cookies stay behind: the session is none of its business. */
const CDN_HEADERS = [
    'Accept',
    'If-Modified-Since',
    'If-None-Match',
    'If-Range',
    'Range',
];

/**
 * The admin panel's Worker. Pages are served without it (`run_worker_first`); it passes the API and render
 * images through on the panel's own origin, so the session cookie belongs to the panel. The
 * development proxy in vite.config.ts matches it.
 */
export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const { pathname, search } = new URL(request.url);

        if (/^\/v[12]\//.test(pathname)) {
            return withProxyHeaders(await env.API.fetch(request));
        }
        if (pathname.startsWith('/creations/')) {
            if (request.method !== 'GET' && request.method !== 'HEAD') {
                return new Response(null, {
                    status: 405,
                    headers: { Allow: 'GET, HEAD' },
                });
            }
            const headers = new Headers();
            for (const name of CDN_HEADERS) {
                const value = request.headers.get(name);
                if (value !== null) headers.set(name, value);
            }
            return withProxyHeaders(
                await fetch(`${env.ASSETS_ORIGIN}${pathname}${search}`, {
                    method: request.method,
                    headers,
                }),
            );
        }

        const file = await env.ASSETS.fetch(request);
        // A hashed file from an earlier deployment falls back to index.html, which the browser
        // would then keep as that file for a year. No real file there is HTML.
        if (
            pathname.startsWith('/assets/') &&
            file.headers.get('Content-Type')?.startsWith('text/html')
        ) {
            return new Response('Not found', {
                status: 404,
                headers: { 'Cache-Control': 'no-store' },
            });
        }
        return file;
    },
};

function withProxyHeaders(response: Response): Response {
    // A fetched response's headers can't be changed; a copy's can
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(PROXY_HEADERS)) {
        copy.headers.set(name, value);
    }
    return copy;
}
