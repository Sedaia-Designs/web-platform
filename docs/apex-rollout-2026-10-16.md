# Apex rollout record — 2026-10-16 UTC

## Released versions and boundaries

- The tested `business-buildout` tree at `1547f8f` was copied without file changes into release PR [#8](https://github.com/Sedaia-Designs/web-platform/pull/8). Both Git tree hashes were `bf8c68e9d835ee1d45f555fae5aa78daa9483ab5`. PR #8 passed CI and Vercel checks and was rebase-merged to `main` at `916c1df71de572e78d94421030d332ca12d5b5b8`. The superseded PR #7 was closed without changing its branch.
- Vercel project `web-platform` (`prj_mQwSPEn9gkFOK7CdQ8nSNgvuXgY5`) serves production deployment `dpl_2CJGDS5KYxtosZUrdqvqyPuUhphn` at both `www.sedaia-designs.org` and `www.sakura-sedaia.com`. Its SACR and Blender Development deep links returned HTTP 200 before and after domain cutover.
- The App Engine `default` service in project `sedaia-platform-api` serves version `20261016t043651` at 100% traffic. The previous serving version was `20261005t014017` at 100%.
- `sedaia-designs.org` redirects to `www.sedaia-designs.org`, and `sakura-sedaia.com` redirects to `www.sakura-sedaia.com`, both with HTTP 308. The domain moves stayed within Vercel; no DNS nameserver changes were made. Cloudflare remains authoritative for `sedaia-designs.org` DNS.

## Verification

| Gate | Result |
| --- | --- |
| PR #8 required CI and Vercel checks | Passed before merge |
| Main push CI for `916c1df` | Passed |
| Automatic API workflow on push | Stopped at Google WIF authentication before deployment; no traffic changed |
| Manual API workflow [run 38851196284](https://github.com/Sedaia-Designs/web-platform/actions/runs/38851196284) on `916c1df` | Passed API build, tests, Google authentication, App Engine deployment, and public API smoke checks |
| Independent API smoke against `api.sedaia-designs.org` | Passed health, product catalogs, latest routes, redirects, and checksums |
| Same complete API smoke through both production `www` hosts | Passed |
| Business priority routes | SACR and Blender Development returned HTTP 200 and rendered in isolated headless Firefox sessions |
| Portfolio homepage | Returned HTTP 200 and rendered in isolated headless Firefox |
| First public creation asset route | HTTP 308 to the expected `assets.sedaia-designs.org` object |
| Post-cutover observation | Both priority pages and the portfolio homepage remained HTTP 200; API traffic remained 100% on the new version |

The render gallery is intentionally incomplete at this release. The user accepted that remaining frontend work; the 58-entry renders API and sampled CDN image objects were validated during dev testing. No interactive download click, form submission, accessibility audit, load test, or rollback exercise was performed.

## Rollback targets

| Component | Previous target |
| --- | --- |
| Business `www` and linked apex redirect | Vercel project `sakura-portfolio-legacy` (`prj_mavZVRiVaSP8LgEOR9GGEH019vv0`), deployment `dpl_2FVankLUaGmAtPsVU5f2tq2vz5N8` |
| Portfolio `www` and linked apex redirect | Vercel project `sakura-portfolio-static` (`prj_V2XmpxsSyfaIH4VgIModWfTxUwJn`), deployment `dpl_ESgny4PYT1xfj8eAocwZbq32kcDX` |
| API serving traffic | App Engine `default` version `20261005t014017` |

Vercel's [project-domain move endpoint](https://vercel.com/docs/rest-api/projects/move-a-project-domain) moved each `www` domain and automatically moved its linked apex redirect. To restore a previous site, move that `www` domain from `web-platform` back to its former project ID, then verify the `www` deployment and apex 308 redirect. Restore the API's prior traffic split separately if its catalog or download routes fail. Do not roll back the already-applied database migrations automatically.

## Follow-up issue

The API workflow is configured to run on both `push` and `workflow_dispatch`, but Google WIF provider `github-actions/providers/web-platform` currently requires `assertion.event_name=='workflow_dispatch'`. This made the push-triggered deployment fail with `unauthorized_client` even though main CI passed. The manual workflow completed successfully. Align the provider condition and workflow trigger, then exercise the push path before relying on automatic API releases.
