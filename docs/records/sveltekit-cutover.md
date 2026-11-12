# SvelteKit production cutover runbook

This runbook moves both sites from the SolidJS apps to the SvelteKit apps, each in its own Vercel project. It covers both production and dev.

**Status: completed.** Both sites run on the SvelteKit projects. The SolidJS code and the `web-platform` Vercel project were deleted on 2026-11-05. This file is kept as a record. The present tense below describes the state before the cutover.

## Where things stand

| Site                            | Today                                                                   | After the cutover                                                 |
| ------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `www.sedaia-designs.org` + apex | `web-platform` project, `business` service (`apps/business`, SolidJS)   | New project for `apps/business-svelte`, production branch `main`  |
| `www.sakura-sedaia.com` + apex  | `web-platform` project, `portfolio` service (`apps/portfolio`, SolidJS) | New project for `apps/portfolio-svelte`, production branch `main` |
| `dev.sedaia-designs.org`        | `web-platform` on `main`, `business-svelte` service                     | Business project, assigned to the `dev` branch                    |
| `dev.sakura-sedaia.com`         | `web-platform` on `main`, `business-svelte` service                     | Portfolio project, assigned to the `dev` branch                   |

`web-platform` is `prj_mQwSPEn9gkFOK7CdQ8nSNgvuXgY5`. Once this branch is on `main`, its root `vercel.json` serves only the SolidJS production sites. It no longer serves the `dev.*` hosts, so move those domains before merging (step 3).

How each app is configured:

- **`vercel.json`.** Each app's own `vercel.json` sets the framework and Nx build command, the security headers, `X-Robots-Tag: noindex` on its `dev.*` host, and the `/v1` rewrites. On the `dev.*` host, `/v1` goes to the dev App Engine version; on every other host it goes to `api.sedaia-designs.org`. The business app also has the legacy CDN redirects. `src/lib/vercel-config.spec.ts` in each app checks these rules.
- **Cross-site links.** These come from `VERCEL_ENV` at build time (see `packages/ui-svelte/src/lib/sites.ts`).
    - Production deployments link to the `www` domains.
    - Preview deployments, including the `dev` branch, link to the `dev.*` domains.
    - Canonical URLs and sitemaps always use the `www` domains.

## 1. Create the Vercel projects

Create two projects from the `Sedaia-Designs/web-platform` repository, in the same team as `web-platform`:

| Setting                                                              | Business project                                            | Portfolio project       |
| -------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------- |
| Root Directory                                                       | `apps/business-svelte`                                      | `apps/portfolio-svelte` |
| Framework Preset                                                     | SvelteKit (also set by `vercel.json`)                       | SvelteKit               |
| Build Command                                                        | from `vercel.json`; leave it unoverridden                   | from `vercel.json`      |
| Install Command                                                      | default (pnpm, detected from the root `pnpm-lock.yaml`)     | default                 |
| Include source files outside of the Root Directory in the Build Step | On                                                          | On                      |
| Node.js Version                                                      | 24.x (pinned by `engines.node` in the app's `package.json`) | 24.x                    |
| Production Branch                                                    | `main`                                                      | `main`                  |

Then in each project:

1. Enable **Web Analytics**. The apps inject the script in production builds only, from `/_vercel/insights`.
2. Match `web-platform`'s **Deployment Protection**. `dev.*` is a preview branch domain, so Vercel Authentication on preview deployments puts it behind a Vercel login.
3. Leave the environment variables empty. The apps need none; `VERCEL_ENV` is set by Vercel.

Each project builds only when the app, a workspace package it uses, or its dependency entry in `pnpm-lock.yaml` changed; the `ignoreCommand` in its `vercel.json` runs `scripts/vercel-ignore-build.sh`.

## 2. Deploy the `dev` branch

1. Push this branch's commits to a `dev` branch.
2. Check that both new projects deploy it as a preview, and that `web-platform` still builds.
3. On each preview's `*.vercel.app` URL, check that the page loads. `/v1` on that host goes to the production API, which is expected.

## 3. Move the dev domains

1. Move `dev.sedaia-designs.org` from `web-platform` to the business project, and `dev.sakura-sedaia.com` to the portfolio project. Use the project's **Domains** settings or the [project-domain move endpoint](https://vercel.com/docs/rest-api/projects/move-a-project-domain).
2. Assign each domain to the Git branch `dev`.
3. Wait for both domains to show a valid configuration.

## 4. Verify dev

```sh
# Pages, headers, and noindex
curl -sI https://dev.sedaia-designs.org/ | grep -iE '^(HTTP|x-frame-options|x-content-type-options|referrer-policy|permissions-policy|x-robots-tag|content-security-policy)'
curl -sI https://dev.sakura-sedaia.com/ | grep -iE '^(HTTP|x-frame-options|x-robots-tag)'

# API through each dev host (dev App Engine version)
curl -s https://dev.sedaia-designs.org/v1/health
curl -s https://dev.sakura-sedaia.com/v1/health

# Sitemaps and robots: each lists only its own www domain
curl -s https://dev.sedaia-designs.org/sitemap.xml | grep -c '<loc>'
curl -s https://dev.sakura-sedaia.com/sitemap.xml
curl -s https://dev.sakura-sedaia.com/robots.txt

# Redirects between the sites (308, to the dev domains)
curl -sI https://dev.sedaia-designs.org/portfolio | grep -iE '^(HTTP|location)'
curl -sI 'https://dev.sakura-sedaia.com/products?x=1' | grep -iE '^(HTTP|location)'
curl -sI https://dev.sedaia-designs.org/products/sakura-character-rig | grep -iE '^(HTTP|location)'
curl -sI https://dev.sedaia-designs.org/images/headers/about-preview.avif | grep -iE '^(HTTP|location)'
```

Expected:

- HTTP 200, with the four security headers and `x-robots-tag: noindex` on both hosts. The CSP is a `<meta>` tag in the HTML, not a header.
- `{"status":"ok"}` from both `/v1/health` checks.
- `/portfolio` returns 308 to `https://dev.sakura-sedaia.com/`.
- `/products?x=1` on the portfolio returns 308 to `https://dev.sedaia-designs.org/products?x=1`.
- The old SACR URL returns 308 to `/products/assets/sakura-character-rig`.
- The image path returns 307 to `assets.sedaia-designs.org`.

In a browser:

1. Open both home pages, a product page with its downloads, the renders gallery and its modal, and the contact page.
2. Check that the phone menu works at 390px.
3. Check that the navbar links cross between the two `dev.*` domains.
4. Check that the console shows no CSP violations.

## 5. Merge to `main`

1. Write down the current `web-platform` production deployment ID as the rollback target.
2. Merge to `main`. Three deployments follow:
    - `web-platform` redeploys with the SolidJS-only root `vercel.json`. The `www` domains are still on it, so production is unchanged.
    - Both new projects create their first production deployments. These are reachable only on their `*.vercel.app` production URLs.
3. Check that each new production deployment loads on its `*.vercel.app` URL.
4. Check that its navbar and footer links point at the `www` domains.

## 6. Move the production domains

1. Move `www.sedaia-designs.org` from `web-platform` to the business project. The move endpoint also moves the linked apex redirect (`sedaia-designs.org`).
2. Move `www.sakura-sedaia.com` from `web-platform` to the portfolio project, along with its apex redirect.
3. Confirm that both apex domains still redirect to `www` with a 308.

## 7. Verify production

Repeat the checks from step 4 on the `www` domains, with these differences:

- There is no `x-robots-tag` header.
- `/v1` goes to `api.sedaia-designs.org`.
- Redirects go to the `www` domains.

Also check:

- The SACR and Blender Development deep links from the SolidJS era: `/products/sakura-character-rig` and `/products/blender-development` return 308 to their new paths.
- Download links with `?branch=&version=` keep their query string.
- A Web Analytics page view shows up in each project.

Keep watching both sites, the API traffic, and Web Analytics during the soak period.

## Rollback

The `web-platform` project was deleted on 2026-11-05, so the sites can no longer be rolled back to SolidJS. To roll back a bad SvelteKit release, promote an earlier production deployment in the business or portfolio project.

Before the deletion, rollback meant moving each `www` domain, with its apex redirect, back to `web-platform` and promoting the deployment recorded in step 5.

## Cleanup after the soak period

1. Delete the SolidJS code:
    - `apps/business` and `apps/portfolio`
    - `packages/ui`, `packages/cdnHelpers` and `packages/asyncHelpers` (only the SolidJS apps use them)
    - their entries in `pnpm-workspace.yaml`, the root `tsconfig.json` and `nx.json`

    Done on 2026-11-05. The source is archived in `archive/solidjs-2026-11-05.tar.gz`. The database import scripts moved to `database/scripts`, and the Tailwind attribution moved to `packages/ui-svelte/NOTICE.md`.

2. Delete the root `vercel.json` and the `web-platform` Vercel project. Both done on 2026-11-05.
3. Update `READINESS_REPORT.md` and anything else that still describes the services in `web-platform`.
4. Record the cutover like [the apex rollout record](apex-rollout-2026-10-16.md): the deployments, the verification results, and the rollback targets.
