// The portfolio lives at `/portfolio` in this app, and the personal domain serves it as its home page.
// Vercel rewrites `/` on these hosts to the prerendered `/portfolio` page (see the root vercel.json),
// and `src/hooks.ts` maps the same URL to the same route so the client router hydrates the portfolio
// instead of the business home page.

/** Hosts whose home page is the portfolio. `portfolio.localhost` is for local development. */
export const portfolioHosts: ReadonlySet<string> = new Set([
    'sakura-sedaia.com',
    'www.sakura-sedaia.com',
    'dev.sakura-sedaia.com',
    'portfolio.localhost',
]);

export const portfolioPath = '/portfolio';

/** The canonical URL of the portfolio, on the personal domain. */
export const portfolioCanonicalUrl = 'https://www.sakura-sedaia.com/';

/** The origin of the personal domain's canonical URLs. */
export const portfolioOrigin = new URL(portfolioCanonicalUrl).origin;

/** The business site on the domain that pairs with each portfolio host. */
const businessOrigins: Readonly<Record<string, string>> = {
    'sakura-sedaia.com': 'https://www.sedaia-designs.org',
    'www.sakura-sedaia.com': 'https://www.sedaia-designs.org',
    'dev.sakura-sedaia.com': 'https://dev.sedaia-designs.org',
};

/**
 * The origin to prefix the business site's own links with on the portfolio, or `''` to keep them
 * relative. On a portfolio host, `/` is the portfolio itself, so the navbar's links have to leave
 * the personal domain; `portfolio.localhost` pairs with plain `localhost` on the same port.
 */
export function businessOrigin(
    url: Pick<URL, 'hostname' | 'protocol' | 'port'>,
): string {
    if (url.hostname === 'portfolio.localhost') {
        return `${url.protocol}//localhost${url.port ? `:${url.port}` : ''}`;
    }
    return businessOrigins[url.hostname] ?? '';
}

/** The route pathname for a URL: the portfolio for a portfolio host's home page, else unchanged. */
export function portfolioReroute(url: URL): string | undefined {
    if (portfolioHosts.has(url.hostname) && url.pathname === '/') {
        return portfolioPath;
    }
    return undefined;
}
