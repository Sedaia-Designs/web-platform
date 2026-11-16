import { cors } from 'hono/cors';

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

/** CORS middleware that accepts only the exact origins described by `policy`. */
export function allowOrigins(policy: OriginPolicy) {
    const allowed = new Set([
        ...policy.hosts.map((host) => `https://${host}`),
        ...(policy.localPorts ?? []).flatMap((port) => [
            `http://localhost:${port}`,
            `http://127.0.0.1:${port}`,
        ]),
    ]);

    return cors({
        origin: (origin) => (allowed.has(origin) ? origin : null),
        credentials: policy.credentials ?? false,
        allowMethods: policy.allowMethods ?? ['GET', 'HEAD', 'OPTIONS'],
        allowHeaders: policy.allowHeaders ?? [],
    });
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
