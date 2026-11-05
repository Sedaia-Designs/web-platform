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

/** The route pathname for a URL: the portfolio for a portfolio host's home page, else unchanged. */
export function portfolioReroute(url: URL): string | undefined {
    if (portfolioHosts.has(url.hostname) && url.pathname === '/') {
        return portfolioPath;
    }
    return undefined;
}
