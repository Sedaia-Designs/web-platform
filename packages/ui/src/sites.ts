// The two Sedaia sites, each its own SvelteKit app and Vercel project: the business site
// (apps/business-svelte) and Sakura's portfolio (apps/portfolio-svelte). Links between them need the
// other site's origin, which depends on the deployment the page was built for.

export type SiteKey = 'business' | 'portfolio';

/**
 * - `production`: Vercel production deployments (`main`), on the `www` domains
 * - `dev`: Vercel preview deployments, such as the `dev` branch on the `dev.*` domains
 * - `local`: anything else, such as `vite dev`, `vite preview`, and tests
 */
export type Deployment = 'production' | 'dev' | 'local';

/** The origin of each site in each deployment; each app's vercel.json is checked against it. */
export const deploymentOrigins: Readonly<
    Record<Deployment, Readonly<Record<SiteKey, string>>>
> = {
    production: {
        business: 'https://www.sedaia-designs.org',
        portfolio: 'https://www.sakura-sedaia.com',
    },
    dev: {
        business: 'https://dev.sedaia-designs.org',
        portfolio: 'https://dev.sakura-sedaia.com',
    },
    local: {
        business: 'http://localhost:3002',
        portfolio: 'http://localhost:3003',
    },
};

/** The deployment `VERCEL_ENV` stands for; each app's vite.config.ts passes the result to the build. */
export function deploymentFor(vercelEnv: string | undefined): Deployment {
    if (vercelEnv === 'production') return 'production';
    if (vercelEnv === 'preview') return 'dev';
    return 'local';
}

/** Replaced at build time by each app's vite.config.ts (`define`); undeclared in tests. */
declare const __SEDAIA_DEPLOYMENT__: Deployment | undefined;

/** The deployment this code was built for, set by each app's vite.config.ts; `local` when unset. */
export const deployment: Deployment =
    typeof __SEDAIA_DEPLOYMENT__ === 'undefined'
        ? 'local'
        : __SEDAIA_DEPLOYMENT__;

/** Where links to each site go from this build: the same deployment's other site. */
export const siteOrigins = deploymentOrigins[deployment];

/** The production origin of each site; canonical URLs and sitemaps always point here. */
export const canonicalOrigins = deploymentOrigins.production;

export const siteNames: Readonly<Record<SiteKey, string>> = {
    business: 'Sedaia Designs',
    portfolio: 'Sakura Sedaia',
};

/** A shared image for pages without one of their own that link previews can show. */
export interface ShareImage {
    /** Root-relative CDN path of a JPEG, PNG, or WebP image (link previews don't show AVIF) */
    path: string;
    alt: string;
    width?: number;
    height?: number;
}

/** The share image for pages without a suitable one of their own. */
export const DEFAULT_SHARE_IMAGE: ShareImage = {
    path: '/creations/2025/renders/birthday-overlook/preview.webp',
    alt: 'Birthday Overlook, a Minecraft style render by Sedaia Designs',
    width: 1920,
    height: 804,
};
