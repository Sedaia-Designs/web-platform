import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.ts';

/** Header read by shared caches (Vercel, Cloudflare) in place of `Cache-Control`; browsers ignore it. */
export const CDN_CACHE_CONTROL = 'CDN-Cache-Control';

export interface PublicCacheOptions {
    /** Seconds a browser reuses a response without asking again. */
    browserMaxAge?: number;
    /** Seconds a shared cache treats a response as fresh. */
    cdnMaxAge?: number;
    /** Seconds after `cdnMaxAge` a shared cache may serve it stale while refreshing. */
    staleWhileRevalidate?: number;
}

/**
 * Marks successful `GET` and `HEAD` responses (2xx and 3xx) as publicly cacheable:
 * briefly by browsers through `Cache-Control`, and longer by the CDN in front of the API
 * through `CDN-Cache-Control` with `stale-while-revalidate`. Error responses get no cache
 * headers, so a transient failure is never cached.
 */
export function publicCacheHeaders({
    browserMaxAge = 60,
    cdnMaxAge = 5 * 60,
    staleWhileRevalidate = 24 * 60 * 60,
}: PublicCacheOptions = {}) {
    const browser = `public, max-age=${browserMaxAge}`;
    const cdn = `public, max-age=${cdnMaxAge}, stale-while-revalidate=${staleWhileRevalidate}`;

    return createMiddleware<AppEnv>(async (c, next) => {
        await next();
        if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return;
        if (c.res.status < 200 || c.res.status > 399) return;
        c.res.headers.set('Cache-Control', browser);
        c.res.headers.set(CDN_CACHE_CONTROL, cdn);
    });
}
