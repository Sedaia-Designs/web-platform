// Checks this app's vercel.json, which configures its own Vercel project: the dev host it treats
// specially has to be the dev origin in @sedaia/ui's sites.ts, so the two can't drift apart.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deploymentOrigins } from '@sedaia/ui';

const SITE = 'portfolio';

interface Condition {
    type: string;
    value: string;
}

interface HeaderRule {
    source: string;
    has?: Condition[];
    missing?: Condition[];
    headers: { key: string; value: string }[];
}

interface RouteRule {
    source: string;
    has?: Condition[];
    destination: string;
}

const read = (file: string) =>
    JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as unknown;

const config = read('../../vercel.json') as {
    framework: string;
    buildCommand: string;
    headers: HeaderRule[];
    redirects?: RouteRule[];
    rewrites: RouteRule[];
};
const { name, engines } = read('../../package.json') as {
    name: string;
    engines: { node: string };
};

const devHost = new URL(deploymentOrigins.dev[SITE]).host;
const hosts = (rule: { has?: Condition[] }) =>
    (rule.has ?? [])
        .filter(({ type }) => type === 'host')
        .map(({ value }) => value);

describe('vercel.json', () => {
    it('builds this app as SvelteKit through Nx', () => {
        expect(config.framework).toBe('sveltekit');
        expect(config.buildCommand).toBe(`npx nx run ${name}:build`);
    });

    it('builds on Node 24, the version CI uses', () => {
        // Vercel picks the Node.js major version from engines.node
        expect(engines.node).toBe('>=24.21.0 <25');
    });

    it('sends the security headers on every host and path', () => {
        const rule = config.headers.find(
            ({ source, has }) => source === '/(.*)' && !has,
        );
        expect(rule?.headers.map(({ key }) => key)).toEqual([
            'X-Frame-Options',
            'X-Content-Type-Options',
            'Referrer-Policy',
            'Permissions-Policy',
        ]);
    });

    it('keeps search engines off the dev host only', () => {
        const noindex = config.headers.filter(({ headers }) =>
            headers.some(({ key }) => key === 'X-Robots-Tag'),
        );
        expect(noindex.map(hosts)).toEqual([[devHost]]);
    });

    it('caches production /v1 rewrites on the CDN, but not on the dev host', () => {
        // Vercel caches an external rewrite only when this header opts the project in; the API's
        // CDN-Cache-Control then decides what is cached. The tag lets `vercel cache invalidate
        // --tag api-v1` refresh every cached API response at once.
        const caching = config.headers
            .filter(({ source }) => source === '/v1/(.*)')
            .map(({ has, missing, headers }) => ({
                has: hosts({ has }),
                missing: hosts({ has: missing }),
                headers: Object.fromEntries(
                    headers.map(({ key, value }) => [key, value]),
                ),
            }));
        expect(caching).toEqual([
            {
                has: [],
                missing: [devHost],
                headers: {
                    'x-vercel-enable-rewrite-caching': '1',
                    'Vercel-Cache-Tag': 'api-v1',
                },
            },
            {
                has: [devHost],
                missing: [],
                headers: { 'x-vercel-enable-rewrite-caching': '0' },
            },
        ]);
    });

    it('sends /v1 to the production API on every host, including the dev host', () => {
        const api = config.rewrites.filter(({ source }) =>
            source.startsWith('/v1/'),
        );
        expect(api.map((rule) => [hosts(rule), rule.destination])).toEqual([
            [[], 'https://api.sedaia-designs.org/v1/:path*'],
        ]);
    });

    it('sends only the public /v2 renders tree to the API, never /v2/admin or /v2/ci', () => {
        const api = config.rewrites.filter(({ source }) =>
            source.startsWith('/v2/'),
        );
        expect(api.map((rule) => [rule.source, rule.destination])).toEqual([
            [
                '/v2/creations/:path*',
                'https://api.sedaia-designs.org/v2/creations/:path*',
            ],
        ]);
    });

    it('leaves /v2 caching to Cloudflare, which the admin panel purges', () => {
        const caching = config.headers.filter(({ source }) =>
            source.startsWith('/v2/'),
        );
        expect(
            caching.map(({ source, has, headers }) => ({
                source,
                has,
                headers,
            })),
        ).toEqual([
            {
                source: '/v2/creations/(.*)',
                has: undefined,
                headers: [
                    { key: 'x-vercel-enable-rewrite-caching', value: '0' },
                ],
            },
        ]);
    });
});
