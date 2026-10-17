# Dev deployment test — 2026-10-16 UTC

## Boundaries and versions

- Vercel deployment `dpl_3FJCnkpYRkhs19rkBm2wMGHWjppP` served both dev aliases for the initial checks. It was built from the local `business-buildout` checkout at `bff81cc` plus the dev-only API rewrites in `vercel.json`.
- After commit `4fab32b` was pushed, both dev aliases were moved to its Git-triggered preview, `dpl_6Gfg5Rpq46ZtnHH5vYG22pkPqbGP`. Both API smoke runs passed again through that committed deployment. Check the aliases with `vercel inspect` for their current target after later pushes.
- App Engine project `sedaia-platform-api`, service `default`, version `dev-bff81cc` was deployed from the staged API artifact with `--no-promote`. Its version URL is `https://dev-bff81cc-dot-sedaia-platform-api.uc.r.appspot.com`.
- Before and after the deployment, the App Engine service assigned 100% of production traffic to `20261005t014017`. The public `api.sedaia-designs.org` and both apex website aliases were not changed.
- The dev host `/v1/*` rewrites target the isolated version. The general `/v1/*` rewrite still targets `api.sedaia-designs.org`. Update the dev target when deploying a replacement API version.

## Results

| Check                                  | Result                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Nx `api:appengine-stage`               | Passed; staged `app.yaml` and `sedaia-api-all.jar`                                                           |
| App Engine isolated version smoke      | Passed: health, product catalogs, latest versions, download redirects, checksums                             |
| Both dev host API smoke runs           | Passed with the same checks through Vercel                                                                   |
| Both dev host `/v1/health`             | HTTP 200 JSON, `{"status":"ok"}`                                                                             |
| Business product API through dev host  | HTTP 200 JSON                                                                                                |
| Headless Firefox business product page | Rendered the Sakura Character Rig page, including its image and content                                      |
| Headless Firefox portfolio homepage    | Rendered the portfolio page, including its profile image and content                                         |
| Renders catalog                        | 58 entries returned through `dev.sedaia-designs.org/v1/creations/renders`                                    |
| First five catalog render CDN objects  | GET range requests returned HTTP 206; CDN HEAD requests returned 403, so GET is the valid availability check |

The headless browser checks used disposable profiles and did not attach to the user's signed-in Firefox session. The first renders-page screenshot was taken while its client-side data request still displayed `Loading...`; it does not establish whether the gallery finishes rendering. No form submission, download interaction, accessibility audit, load test, or rollback exercise was performed.

## Follow-up before apex release

- Verify the renders gallery after loading and its interaction paths in a browser.
- Verify the remaining frontend content and user flows, including contact and download controls.
- The required GitHub `main` CI check passed for `4fab32b` (2m44s), and its Git-triggered Vercel preview completed successfully. Confirm these checks again for the final PR head after later pushes.
- Plan an API production traffic promotion and rollback exercise separately from the dev version test.
