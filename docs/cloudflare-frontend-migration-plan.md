# Contingency plan: moving the SvelteKit frontends from Vercel to Cloudflare

**Status: not scheduled.** On 2026-11-05 we decided to keep both SvelteKit apps on Vercel Pro. This plan is for later, in case one of the triggers below happens. It doesn't need to be done before anything else.

## Current hosting

| Piece                                             | Provider                                        |
| ------------------------------------------------- | ----------------------------------------------- |
| PostgreSQL                                        | Neon                                            |
| Ktor API (`apps/api`)                             | Google App Engine (`sedaia-platform-api`, `uc`) |
| Frontends (`business-svelte`, `portfolio-svelte`) | Vercel Pro, one project per app                 |
| CDN (`assets.sedaia-designs.org`)                 | Cloudflare R2                                   |
| Documentation site                                | Cloudflare Workers                              |
| `sedaia-designs.org`                              | Cloudflare (registrar + DNS)                    |
| `sakura-sedaia.com`                               | Vercel Domains                                  |

The plan would move only the frontends. The API and database stay where they are, because Workers can't run a long-lived JVM server and Neon is still the best place for Postgres. The end state would be three providers: Cloudflare, Google Cloud and Neon.

## When to start

Start once any of these is true:

- **Usage keeps going past Pro's $20 credit.** Check Vercel → Usage. The likely causes are CDN requests, Fast Data Transfer, Web Analytics events or function CPU.
- **A second person needs to deploy.** Each developer seat on Vercel is $20/month; Cloudflare doesn't charge per person.
- **Traffic reaches tens of millions of requests a month.** At around 100M requests/month, Vercel costs roughly $200+ and Workers about $45.
- **Vercel changes Pro pricing or limits** in a way that hurts these sites.

Before acting on a trigger, redo the cost comparison with real numbers from both dashboards.

## Cost snapshot (list prices on 2026-11-05)

|                       | Vercel Pro                                                                                                              | Cloudflare Workers Paid                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Base                  | $20/mo, including $20 of usage credit and 1 deploying seat                                                              | $5/mo per account. The docs Worker may already pay this                 |
| Extra deploying seats | $20/mo each                                                                                                             | $0                                                                      |
| Requests              | 10M CDN requests/mo included, then $2 per 1M (the Pro docs say only 1M are included on the new flat-rate CDN, so check) | 10M/mo included, then $0.30 per 1M. Requests for static assets are free |
| Bandwidth             | 1 TB/mo included, then $0.15/GB                                                                                         | Not charged                                                             |
| Compute               | Active CPU $0.128/hr, memory $0.0106/GB-hr, $0.60 per 1M invocations                                                    | 30M CPU-ms/mo included, then $0.02 per 1M CPU-ms                        |
| Analytics             | Web Analytics: $3 per 100K events                                                                                       | Web Analytics: free (but see "Open decisions")                          |

At current traffic the saving is about $15–20/month. Sources: [Vercel pricing](https://vercel.com/pricing), [Vercel Pro docs](https://vercel.com/docs/plans/pro), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).

## Do these first

1. **Move `sakura-sedaia.com` onto Cloudflare.** A Worker custom domain needs its zone on Cloudflare. Doing this also makes a CDN on a `sakura-sedaia.com` subdomain possible with R2. It's worth doing anyway: point the domain at Vercel with DNS-only (grey-cloud) records and nothing breaks.
2. **Delete the SolidJS apps.** The SolidJS apps (`apps/business`, `apps/portfolio`) and the root `web-platform` Vercel project are removed after the production cutover (`docs/sveltekit-cutover.md`). Migrating after that means there's nothing on Vercel left to keep running.

## What depends on Vercel today

| Vercel-specific piece                                                                                                              | Where                                                                       | Cloudflare replacement                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@sveltejs/adapter-vercel`                                                                                                         | `apps/*-svelte/vite.config.ts`, `package.json`                              | `@sveltejs/adapter-cloudflare` plus a `wrangler.jsonc` per app (static assets binding, custom domains, `dev` environment)                                                                                                           |
| Nx build output `.vercel/output`                                                                                                   | `apps/*-svelte/package.json` → `nx.targets.build.outputs`                   | `.svelte-kit/cloudflare`                                                                                                                                                                                                            |
| Security headers in `vercel.json`                                                                                                  | both apps                                                                   | `static/_headers` for prerendered files. Server responses (404s, redirects) get the same headers set in `hooks.server.ts`                                                                                                           |
| `X-Robots-Tag: noindex` on `dev.*`                                                                                                 | both `vercel.json` files                                                    | A `_headers` rule on the `https://dev.<domain>/*` URL pattern (check host patterns are supported), or a check of the host in `hooks.server.ts`                                                                                      |
| `/v1/*` rewrite to the API (dev host → `dev-dot-sedaia-platform-api.uc.r.appspot.com`, everything else → `api.sedaia-designs.org`) | both `vercel.json` files                                                    | Proxy it in `hooks.server.ts`: when the path starts with `/v1/`, `fetch` the matching upstream and return the response. `_redirects` can't proxy to another origin. Keeping it same-origin preserves the CSP's `connect-src 'self'` |
| Legacy CDN redirects (`/images`, `/downloads`, `/creations/:year`)                                                                 | `apps/business-svelte/vercel.json`                                          | `static/_redirects` (keep 302 vs 301 as they are), or add them to `legacyRedirect`                                                                                                                                                  |
| `VERCEL_ENV` → `deploymentFor()`                                                                                                   | `packages/ui-svelte/src/lib/sites.ts`, `vite.config.ts` `define`            | A build variable of our own (e.g. `SEDAIA_DEPLOYMENT=production\|dev`) set per branch in Workers Builds. Update the docs in `sites.ts` and `sites.spec.ts`                                                                          |
| `@vercel/analytics` `inject()`                                                                                                     | `apps/business-svelte/src/routes/+layout.svelte` (and the portfolio layout) | See "Open decisions"                                                                                                                                                                                                                |
| `/_vercel/` exception in the business redirect                                                                                     | `apps/portfolio-svelte/src/lib/business-redirect.ts` and spec               | Remove `vercel` from `ownPaths`, or swap in whatever path the analytics replacement uses                                                                                                                                            |
| `vercel-config.spec.ts`                                                                                                            | both apps                                                                   | Rewrite to check `_headers`, `_redirects`, `wrangler.jsonc` and the `/v1` proxy against `sites.ts`                                                                                                                                  |
| Node 24 pin (`engines.node`)                                                                                                       | both `package.json`                                                         | Keep it for local and CI builds. The Workers runtime isn't Node: the server code (`hooks.server.ts`, the redirect helpers) uses only web APIs, so `nodejs_compat` shouldn't be needed. Check this at build                          |
| Deployment Protection on `dev.*`                                                                                                   | Vercel project settings                                                     | Cloudflare Access (Zero Trust free plan) on `dev.sedaia-designs.org` and `dev.sakura-sedaia.com`                                                                                                                                    |
| Per-push previews                                                                                                                  | Vercel Git integration                                                      | Workers Builds connected to the repo. `main` deploys production, `dev` deploys the `dev` environment, and other branches get preview URLs                                                                                           |

Most routes are prerendered (`export const prerender = true` in the business layout), so most traffic would be free static-asset requests. Only unmatched URLs, redirects and `/v1` would run the Worker.

## Open decisions

- **Analytics.** Cloudflare Web Analytics loads its beacon from `static.cloudflareinsights.com`, which breaks the CLAUDE.md rule against loading public assets from external domains. That rule is why the Vercel script is loaded same-origin. Options:
    1. Find out whether the beacon can be served same-origin, and get it allowed.
    2. Use a self-hostable analytics tool, either on our own domains or as a route in the Worker.
    3. Use only the server-side zone analytics Cloudflare gives every proxied zone. These count requests, not page views or visitors.
- **Proxied (orange-cloud) Worker domains.** Worker custom domains are always proxied. Check that zone settings (SSL mode, any WAF or caching rules) don't conflict with the headers and redirects above.

## Steps

1. Make the two dependencies above (the `sakura-sedaia.com` move and the SolidJS removal) true.
2. On a branch, switch both apps to `adapter-cloudflare`, add the `wrangler.jsonc` files, and move every row of the table above to its replacement. Update the specs. `npx nx run-many -t build test lint` must pass.
3. Create the two Workers with Workers Builds, building from the repo root with the same Nx build commands. Deploy the `dev` branch to `workers.dev` URLs first.
4. Check on the `workers.dev` URLs:
    - headers and CSP on a prerendered page and on a 404;
    - every legacy redirect, and the portfolio → business redirect;
    - `/v1` proxying to the right API on each host;
    - cross-site links point at the `dev.*` hosts.
5. Move `dev.*` to the Workers, put Cloudflare Access in front of them, and check them again.
6. Move the apex and `www` production domains to the Workers. Keep the Vercel projects deployable as a rollback: switching back means pointing the DNS records at Vercel again.
7. After two weeks without problems, remove `vercel.json`, the Vercel dependencies and the Vercel projects. Then downgrade or cancel Vercel Pro and update the README files and `docs/sveltekit-cutover.md`.

## Rollback

Until step 7, the Vercel projects stay where they are. To roll back, point the domain DNS records at Vercel again (`cname.vercel-dns.com`, DNS-only). Vercel keeps serving the last production deployment, so no rebuild is needed.
