// Checks the personal-domain routing in the root vercel.json against `portfolio-host.ts`, so the
// two lists of hosts can't drift apart, and checks the redirect that sends business pages off the
// personal domain never catches the files the portfolio itself needs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { businessOrigin, portfolioHosts } from './portfolio-host.ts';

interface HostCondition {
    type: string;
    value: string;
}

interface Rule {
    source: string;
    has?: HostCondition[];
    destination: string | { service: string; path?: string };
}

const config = JSON.parse(
    readFileSync(new URL('../../../../vercel.json', import.meta.url), 'utf8'),
) as { redirects: Rule[]; rewrites: Rule[] };

const forHost = (rules: Rule[], host: string) =>
    rules.filter((rule) =>
        rule.has?.some(({ type, value }) => type === 'host' && value === host),
    );

// `portfolio.localhost` is the local development host; Vercel never sees it
const deployedHosts = [...portfolioHosts].filter(
    (host) => host !== 'portfolio.localhost',
);

const pageRedirect = (host: string) => {
    const rule = forHost(config.redirects, host).find(
        (redirect) => redirect.source !== '/portfolio',
    );
    if (!rule) throw new Error(`No page redirect for ${host}`);
    return rule;
};

describe.each(deployedHosts)('vercel.json on %s', (host) => {
    it('serves the portfolio, its sitemap, and its robots.txt from the SvelteKit app', () => {
        const rewrites = forHost(config.rewrites, host);
        const destination = (source: string) =>
            rewrites.find((rule) => rule.source === source)?.destination;

        expect(destination('/')).toEqual({
            service: 'business-svelte',
            path: '/portfolio',
        });
        expect(destination('/sitemap.xml')).toEqual({
            service: 'business-svelte',
            path: '/portfolio/sitemap.xml',
        });
        expect(destination('/robots.txt')).toEqual({
            service: 'business-svelte',
            path: '/portfolio/robots.txt',
        });
        expect(destination('/(.*)')).toEqual({ service: 'business-svelte' });
    });

    it('redirects business pages to the paired business domain', () => {
        const origin = businessOrigin({
            hostname: host,
            protocol: 'https:',
            port: '',
        });

        expect(origin).not.toBe('');
        expect(pageRedirect(host).destination).toBe(`${origin}/$1`);
    });

    // The rule's source is a path-to-regexp pattern whose only group is a plain regular expression
    const matches = (path: string) =>
        new RegExp(`^${pageRedirect(host).source}$`).test(path);

    it.each([
        '/products',
        '/products/assets/sakura-character-rig',
        '/contact',
        '/creations/renders',
        '/legal/privacy',
        '/portfolio/sitemap.xml',
    ])('redirects %s', (path) => {
        expect(matches(path)).toBe(true);
    });

    it.each([
        '/',
        '/portfolio',
        '/_app/immutable/entry/start.js',
        '/_app/version.json',
        '/_vercel/insights/script.js',
        '/v1/creations/renders/latest/5',
        '/robots.txt',
        '/sitemap.xml',
        '/favicon.ico',
    ])('keeps %s on the personal domain', (path) => {
        expect(matches(path)).toBe(false);
    });
});
