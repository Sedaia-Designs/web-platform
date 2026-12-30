import { createRouter } from './router.ts';

/**
 * `/creations/*` for local dev only, enabled by `LOCAL_ASSETS=true` in `.env`. `wrangler dev`
 * simulates R2, so a render published locally is copied into the simulated bucket and never
 * reaches the CDN. The admin app's dev proxy sends `/creations/` here instead: a file in the
 * local bucket is served from it, and anything else (such as seeded renders) comes from the CDN.
 * Without the flag, as in production, every request falls through to the 404 handler.
 */
export const localAssets = createRouter();

localAssets.get('/*', async (c, next) => {
    if (c.env.LOCAL_ASSETS !== 'true') return next();

    const key = c.req.path.slice(1);
    const object = await c.env.ASSETS_BUCKET.get(key, {
        onlyIf: c.req.raw.headers,
    });
    if (object === null) {
        const cdn = await fetch(`${c.env.ASSETS_ORIGIN}${c.req.path}`, {
            headers: conditionalHeaders(c.req.raw.headers),
        });
        return new Response(cdn.body, cdn);
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('ETag', object.httpEtag);
    headers.set('Cache-Control', 'no-cache');
    // Without a body the ETag still matched, so the browser's copy is current
    if (!('body' in object))
        return new Response(null, { status: 304, headers });
    return new Response(object.body, { headers });
});

/** The request's cache validators, so the CDN can answer 304 too. */
function conditionalHeaders(from: Headers): Headers {
    const headers = new Headers();
    for (const name of ['If-None-Match', 'If-Modified-Since']) {
        const value = from.get(name);
        if (value !== null) headers.set(name, value);
    }
    return headers;
}
