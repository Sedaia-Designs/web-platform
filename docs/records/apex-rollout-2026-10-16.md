# Apex rollout record — 2026-10-16 UTC

## Released versions and boundaries

- The tested `business-buildout` tree at `1547f8f` was copied without file changes into release PR [#8](https://github.com/Sedaia-Designs/web-platform/pull/8). Both Git tree hashes were `bf8c68e9d835ee1d45f555fae5aa78daa9483ab5`. PR #8 passed CI and Vercel checks and was rebase-merged to `main` at `916c1df71de572e78d94421030d332ca12d5b5b8`. The superseded PR #7 was closed without changing its branch.
- Vercel project `web-platform` (`prj_mQwSPEn9gkFOK7CdQ8nSNgvuXgY5`) serves production deployment `dpl_2CJGDS5KYxtosZUrdqvqyPuUhphn` at both `www.sedaia-designs.org` and `www.sakura-sedaia.com`. Its SACR and Blender Development deep links returned HTTP 200 before and after domain cutover.
- The App Engine `default` service in project `sedaia-platform-api` serves version `20261016t043651` at 100% traffic. The previous serving version was `20261005t014017` at 100%.
- `sedaia-designs.org` redirects to `www.sedaia-designs.org`, and `sakura-sedaia.com` redirects to `www.sakura-sedaia.com`, both with HTTP 308. The domain moves stayed within Vercel; no DNS nameserver changes were made. Cloudflare remains authoritative for `sedaia-designs.org` DNS.

## Verification

| Gate                                                                                                                        | Result                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| PR #8 required CI and Vercel checks                                                                                         | Passed before merge                                                                                            |
| Main push CI for `916c1df`                                                                                                  | Passed                                                                                                         |
| Initial automatic API workflow on push                                                                                      | Stopped at Google WIF authentication before deployment; no traffic changed; resolved in the follow-up below    |
| Manual API workflow [run 38851196284](https://github.com/Sedaia-Designs/web-platform/actions/runs/38851196284) on `916c1df` | Passed API build, tests, Google authentication, App Engine deployment, and public API smoke checks             |
| Independent API smoke against `api.sedaia-designs.org`                                                                      | Passed health, product catalogs, latest routes, redirects, and checksums                                       |
| Same complete API smoke through both production `www` hosts                                                                 | Passed                                                                                                         |
| Business priority routes                                                                                                    | SACR and Blender Development returned HTTP 200 and rendered in isolated headless Firefox sessions              |
| Portfolio homepage                                                                                                          | Returned HTTP 200 and rendered in isolated headless Firefox                                                    |
| First public creation asset route                                                                                           | HTTP 308 to the expected `assets.sedaia-designs.org` object                                                    |
| Post-cutover observation                                                                                                    | Both priority pages and the portfolio homepage remained HTTP 200; API traffic remained 100% on the new version |

The render gallery is intentionally incomplete at this release. The user accepted that remaining frontend work; the 58-entry renders API and sampled CDN image objects were validated during dev testing. No interactive download click, form submission, accessibility audit, load test, or rollback exercise was performed.

## Rollback targets

| Component                                | Previous target                                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Business `www` and linked apex redirect  | Vercel project `sakura-portfolio-legacy` (`prj_mavZVRiVaSP8LgEOR9GGEH019vv0`), deployment `dpl_2FVankLUaGmAtPsVU5f2tq2vz5N8` |
| Portfolio `www` and linked apex redirect | Vercel project `sakura-portfolio-static` (`prj_V2XmpxsSyfaIH4VgIModWfTxUwJn`), deployment `dpl_ESgny4PYT1xfj8eAocwZbq32kcDX` |
| API serving traffic                      | App Engine `default` version `20261005t014017`                                                                               |

Vercel's [project-domain move endpoint](https://vercel.com/docs/rest-api/projects/move-a-project-domain) moved each `www` domain and automatically moved its linked apex redirect. To restore a previous site, move that `www` domain from `web-platform` back to its former project ID, then verify the `www` deployment and apex 308 redirect. Restore the API's prior traffic split separately if its catalog or download routes fail. Do not roll back the already-applied database migrations automatically.

## Automatic API deployment follow-up

The initial push-triggered deployment failed with `unauthorized_client` because Google WIF provider `github-actions/providers/web-platform` allowed only `workflow_dispatch`. The provider condition now accepts `push` or `workflow_dispatch` only for repository `Sedaia-Designs/web-platform`, ref `refs/heads/main`, and workflow `.github/workflows/api-deploy.yml@refs/heads/main`.

PR [#10](https://github.com/Sedaia-Designs/web-platform/pull/10) passed required CI and Vercel checks and was rebase-merged to `main` at `92a4916ea481fb04741179156e0202918f88e91a`. A CI run exposed concurrent Gradle build and test tasks writing the same Kotlin cache; the API Nx test target now depends on its build, and the next CI run passed. The resulting [automatic API push run 38853509316](https://github.com/Sedaia-Designs/web-platform/actions/runs/38853509316) waited for successful main CI on that exact commit, passed Google authentication, deployed App Engine, and passed its endpoint smoke check. Independent public API smoke passed health, catalogs, latest routes, redirects, and checksums. App Engine `default` serves version `20261016t050538` at 100% traffic. Automatic API deployment is operational for the exercised main push path. Rollback automation has not been exercised.
