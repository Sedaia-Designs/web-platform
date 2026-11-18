import { cors } from 'hono/cors';
import { csrf } from 'hono/csrf';

export interface OriginPolicy {
    /** Hosts allowed over HTTPS, without a scheme. */
    hosts: readonly string[];
    /** Ports allowed over HTTP on `localhost` and `127.0.0.1`. */
    localPorts?: readonly number[];
    /** Whether browsers may send cookies. */
    credentials?: boolean;
    allowMethods?: string[];
    allowHeaders?: string[];
}

/** The exact origins `policy` describes: HTTPS for each host, HTTP for each local port. */
function originSet(policy: Pick<OriginPolicy, 'hosts' | 'localPorts'>) {
    return new Set([
        ...policy.hosts.map((host) => `https://${host}`),
        ...(policy.localPorts ?? []).flatMap((port) => [
            `http://localhost:${port}`,
            `http://127.0.0.1:${port}`,
        ]),
    ]);
}

/** CORS middleware that accepts only the exact origins described by `policy`. */
export function allowOrigins(policy: OriginPolicy) {
    const allowed = originSet(policy);

    return cors({
        origin: (origin) => (allowed.has(origin) ? origin : null),
        credentials: policy.credentials ?? false,
        allowMethods: policy.allowMethods ?? ['GET', 'HEAD', 'OPTIONS'],
        allowHeaders: policy.allowHeaders ?? [],
    });
}

/**
 * CSRF middleware (AI-written) that answers 403 to a state-changing request a plain HTML
 * form could send (form-encoded, multipart or text/plain body) unless its `Origin` is
 * one of `policy`'s origins. Other requests, such as JSON, can't be sent cross-site
 * without a CORS preflight, which `allowOrigins` already refuses.
 */
export function requireOrigins(
    policy: Pick<OriginPolicy, 'hosts' | 'localPorts'>,
) {
    const allowed = originSet(policy);
    return csrf({ origin: (origin) => allowed.has(origin) });
}

/** Sedaia sites and their local dev servers; mounted on `/v1`. */
export const publicCors = allowOrigins({
    hosts: [
        'sedaia-designs.org',
        'dev.sedaia-designs.org',
        'sakura-sedaia.com',
        'dev.sakura-sedaia.com',
        'docs.sedaia-designs.org',
    ],
    localPorts: [
        3002, // Business
        3003, // Portfolio
        3004, // Admin
        4321, // Docs (Astro default)
    ],
});
