# Production readiness report

**Assessment:** 2026-10-12 12:57 CDT (America/Chicago; source reassessment)<br>
**Repository:** `Sedaia-Designs/web-platform`<br>
**Inspected checkout:** `business-buildout` at `2243e21`, with uncommitted work<br>
**Verdict:** **Not ready for a coordinated production rollout.** The local Nx build, typecheck, test, and lint gate is green, but public pages and the release process remain incomplete. Production API, CI, and deployed sites were not rechecked on 2026-10-12; the production observations below date from 2026-10-04 and must not be treated as current status.

## 2026-10-12 source reassessment

| Area                     | Current evidence and status                                                                                                                                                                                                                                                                                                                                                                                      |
|--------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Workspace                | `npx nx show projects --json` lists six projects, adding `@sedaia/cdnHelpers` since the previous report. Nx used main-process plugins after sandbox socket permission errors.                                                                                                                                                                                                                                    |
| Quality gates            | **Pass locally.** The user reports all 21 targets green with `NX_DAEMON=false NX_ISOLATE_PLUGINS=false npx nx run-many -t build typecheck test eslint:lint --skipNxCache`. An earlier run observed by this audit also passed all 21 targets, using Nx cache for 20. The first sandboxed attempt could not start API build/test because Gradle was denied its cache lock.                                         |
| Business downloads       | **Path aligned in source; browser verification pending, P1.** Both product pages mount catalog download components and `vercel.json` proxies `/v1`. The frontend helpers now request `/v1/products/...`, matching the Ktor route mount. SQL migrations `011` and `012` add SACR `buildKey` and build ordering. Unit tests cover the generated paths, but the proxied browser download flow has not been checked. |
| Business home and routes | **Incomplete, P1.** The home page now mounts render and software showcases. The user confirmed the render paths produced through `showcase-item.tsx` render correctly in the browser. The software showcase still uses three “Project 1/2/3” placeholder cards. Products and creations indexes show launch placeholders; the 404 page retains Solid starter copy. Contact now has methods and content.           |
| Portfolio                | **No longer a starter in source.** `apps/portfolio/src/App.tsx` composes portfolio sections rather than a counter. Its deployment to the intended domain was not checked.                                                                                                                                                                                                                                        |
| Database and deployment  | **P1.** Numbered SQL now extends through `014`, but `database/README.md` still says there is no migration ledger or runner. `vercel.json` defines two services and a proxy, while `git.deploymentEnabled` remains false. Promotion and rollback have not been verified.                                                                                                                                          |
| Production API and CI    | **Current state unverified.** Recheck the former P0 findings below against serving App Engine version, public endpoints, recent GitHub runs, and required checks.                                                                                                                                                                                                                                                |

**Immediate next actions:** verify catalog selection and download redirects through the proxy in a browser. Replace software and route placeholders, verify 404 behavior, and establish migration validation and a repeatable promotion path. Recheck the formerly failing production Blender endpoints and CI before assigning their current severity.

### Quality-gate verification

The 2026-10-12 12:48 CDT rerun returned exit code 0: every selected target passed, with Nx cache used for 20 of 21 targets. The user subsequently ran the same full suite with `--skipNxCache` and reported all 21 targets green; the audit did not capture that run's log. After aligning frontend download paths to `/v1/products/...`, an observed uncached business build, typecheck, test, and lint run passed all seven selected and dependency targets. The corrected CDN path contract retains a leading slash; business download and subrouter tests pass. `ApplicationTest.projectRoutesAreMountedUnderV1` now requests the mounted `/v1/products/...` paths. The earlier failures in this report are resolved as local gate failures. Gradle may still have used its own incremental task cache in the user run. A CI run remains a separate release check.

### Scope of this update

This reassessment reviewed source and ran local Nx tasks. The first run was limited by sandbox access to the Gradle wrapper cache; the allowed rerun completed successfully, using cached results for API build/test. The uncached Nx result and render image browser result were supplied by the user. This update did not deploy, query production services or Neon, inspect recent GitHub Actions or Vercel settings, rerun a dependency audit, or independently perform a browser check. The remainder of this report preserves the 2026-10-04 audit as historical evidence and follow-up guidance; its “current” wording refers to that earlier audit.

## Historical audit — 2026-10-04

This is a living report. Update the assessment date, evidence, and status of each finding after changes or deployments. `P0` means a current production failure or release gate failure; `P1` blocks the intended product rollout; `P2` is important hardening or quality work.

## Current state

| Area                               | Status                  | Evidence                                                                                                                                                                                    |
| ---------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public API health                  | Working                 | `GET /v1/health` returned 200 and JSON.                                                                                                                                                     |
| SACR public catalog                | Working                 | `GET /v1/project/sakura-character-rig` returned 200; Neon has 38 releases and 89 artifacts.                                                                                                 |
| Blender Development public catalog | **Broken, P0**          | Root and `canary/latest` returned 500. App Engine logs show the deployed code queries a table absent from production.                                                                       |
| Production database                | Catalog data present    | Neon has 12 Blender artifacts and both public catalog views. Schema migration execution and validation are still manual.                                                                    |
| API source build/tests             | Pass locally            | Fresh `npx nx run api:build --skipNxCache` and `api:test --skipNxCache` passed. Route tests use fake catalog sources, so they do not catch a missing production table or a mismatched view. |
| Workspace CI                       | **Not functioning, P0** | Latest CI run, and the preceding sampled runs, ended `startup_failure` with zero jobs. The cause was not exposed by the run API.                                                            |
| Local frontend checks              | **Fail, P1**            | `ui:typecheck` fails on `packages/ui/tsconfig.json`; business ESLint reports 521 errors. The remaining targets in the full Nx run completed.                                                |
| Business site                      | Existing site reachable | `www.sedaia-designs.org` returns 200, but its page text identifies a SolidStart site being phased out. `vercel.json` disables Git deployments for this workspace.                           |
| Portfolio site                     | Starter state, P1       | `www.sakura-sedaia.com` returns 200; this checkout's home route is still the Solid starter with a counter and “Hello Solid!” content.                                                       |
| Release publishing                 | Planned only            | `database/plans/release-publishing.md` describes the future API/workflow; there are no authenticated release endpoints or publish-attempt tables in current code.                           |

## Findings and next actions

### P0 — Restore the Blender Development API

The serving App Engine version is `20261005t014017` (100% traffic). Its `BlenderDevelopmentCatalog.artifacts` query uses `project_blender_development_artifacts`. App Engine logged `ERROR: relation "project_blender_development_artifacts" does not exist` for the failing request. The last successful **Deploy API** run used commit `87876de`, before the normalized Blender catalog code reached `main` at `107e44b`. Production already has `blender_development_download_catalog` and all 12 records. The current source reads that view, but its production behavior has not been verified.

**Next:** deploy a build containing `107e44b` or later, then smoke-test `/v1/health`, both root catalogs, both `/{branch}/latest` routes, one redirect from each project, and SACR `/sha`. Add a database-backed integration check or deployment smoke test for the Blender catalog. Health alone was green while this endpoint failed.

### P0 — Make CI start and require it for merges

[The latest CI run](https://github.com/Sedaia-Designs/web-platform/actions/runs/37253585773) ended `startup_failure` with no jobs. The sampled recent CI runs show the same state. The three action tags in `.github/workflows/ci.yml` resolve, so the exact startup cause remains **unconfirmed**. The active `Protect main` ruleset requires a PR and linear history, but has no required status checks. A PR can therefore merge while CI is not executing.

**Next:** diagnose the workflow startup error in GitHub Actions, make one PR run start and complete, then require its build/lint/typecheck/test check in the ruleset. Keep API build and tests in CI with an explicit Java 21 setup, as already done by `.github/workflows/api-deploy.yml`.

### P1 — Clear the local quality gates

The full `npx nx run-many -t build typecheck test eslint:lint` run failed on four targets. Two API targets initially failed only because the sandbox could not write to the existing Gradle cache; fresh allowed API build and test runs passed. The remaining source failures are:

- `ui:typecheck`: TypeScript TS6258 because `paths` is at the top level of `packages/ui/tsconfig.json` instead of inside `compilerOptions`.
- `@sedaia/business:eslint:lint`: 521 errors across six files, mostly Prettier formatting; the non-formatting errors include `URL` marked undefined in import scripts and refs reported always undefined in `subrouter.tsx`.

**Next:** fix these errors in focused changes, then rerun the same Nx targets without changing unrelated in-progress work. Frontend build success alone does not satisfy the CI gate.

### P1 — Complete and deploy the intended frontend experience

In this checkout, `apps/business/src/routes/products` renders only a heading; the SACR page renders a header without catalog/download UI; `projects/index.tsx` is a heading; `contact.tsx` is a header. The business home contains an `Assets` card with “Hello”. `apps/portfolio/src/routes/index.tsx` and the users pages still contain starter/demo content. The 404 pages direct users to Solid documentation. These routes need product content and a basic route-level browser smoke test before a new-site launch.

The current business frontend does not fetch the catalog. The API does not install Ktor CORS, and a response to an `Origin: https://www.sedaia-designs.org` request had no `Access-Control-Allow-Origin` header. Use a same-origin proxy or configure a narrow CORS origin before browser fetches. SACR's catalog exposes `label` but not the `build_key` used by the redirect route; `Pack`/`Packaged` and `default`/`Standard` show why the frontend cannot reliably derive download links. Add `buildKey` or an explicit download URL to the public payload.

`vercel.json` has `git.deploymentEnabled: false`, and there is no Vercel deployment workflow in this repository. The live business site still advertises the older SolidStart site. **Inference:** the current SolidJS workspace is not automatically promoted to the public business domain. Confirm the intended deployment route and add a repeatable promotion and rollback procedure before cutover.

### P1 — Make database changes repeatable

`database/001`–`010` are SQL files without a migration ledger or automated replay check. `003_split_plugin_artifacts.sql` is a one-time legacy conversion that assumes the old shared table exists and drops it after copying. The seed files upsert fixed snapshots. The import scripts can create legacy tables, but are not a general migration runner. The plan in `database/plans/migration-validation.md` identifies the next step; it is not an implemented control.

**Next:** establish a reviewed baseline, validate new migrations on fresh and production-like Neon branches, record migration checksums, and gate production application separately from app deployment. Verify both catalog views and row counts after each migration. Never automatically replay the legacy-only `003` against a fresh database.

### P2 — Improve operations, security posture, and release quality

- **Monitoring:** the health route returns a static `ok` without exercising Neon or either catalog. The API has request logging and generic 500 responses, but no alert or endpoint smoke-check configuration in this repo. Add checks for both public catalogs and alert on sustained 5xx. External GCP alert policies were not audited.
- **Dependency advisories:** `pnpm audit --prod --json` reported zero known production-dependency advisories. The full lockfile audit reported 17 advisories (11 high, six moderate), all in the development dependency graph by pnpm's classification. Triage their actual build/CI exposure and update safely; the audit is a point-in-time registry result.
- **Browser/API boundaries:** keep publishing credentials out of browser code. `ProjectDatabase` reads Neon credentials from a local environment variable or Google Secret Manager; the current secret version is hard-coded as `1`, which makes rotation operationally awkward. The planned release POST endpoints still need per-repository authentication, idempotency, R2 verification, and transaction tests before exposure.
- **HTTP/site quality:** HTTPS and HSTS were present on sampled sites. The sampled responses did not include a Content Security Policy or `X-Content-Type-Options`; assess suitable headers before launch. An unknown route on the live business site returned 200, while the portfolio returned 404. The business response appears to be the older deployed site, so confirm 404 behavior again after the new site is deployed.
- **Documentation/licensing:** root `package.json` declares MIT, but the only tracked `LICENSE` found is under `apps/api` (Apache 2.0). Add or clarify the root license if the repository is intended to be MIT licensed. Update starter metadata and 404 content as the portfolio is completed.

## Verified strengths

- The API has structured 400/404/500 JSON error responses, public catalog routes, and a working App Engine deployment workflow using GitHub OIDC rather than a stored service-account key.
- The normalized Neon catalogs contain the expected historical SACR counts and all 12 Blender Development records; both views exist.
- API build and tests pass from current source. Frontend and shared-package builds completed in the local Nx run.
- `.env/neondb` is ignored by Git. Public fonts/images inspected are local project assets or served from the Sedaia CDN.
- The active branch ruleset blocks deletion and non-fast-forward changes and requires PR rebase merges.

## Verification record and limits

| Check                                                                               | Result                                                                                                                                      |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx nx show projects --json`                                                       | Five projects: business, portfolio, API, UI, async helpers.                                                                                 |
| `npx nx run-many -t build typecheck test eslint:lint`                               | Failed on API build/test due local Gradle cache sandbox access, business ESLint, and UI typecheck. All other selected targets passed.       |
| `npx nx run api:build --skipNxCache` and `api:test --skipNxCache` with cache access | Passed; Gradle test task was up-to-date on the fresh Nx run.                                                                                |
| `pnpm audit --prod --json` / full audit                                             | 0 production advisories / 17 total advisories.                                                                                              |
| Public HTTP checks                                                                  | API health 200, SACR catalog 200, Blender catalog and latest 500; both website roots 200.                                                   |
| Neon read-only counts                                                               | SACR 38 releases/89 artifacts, Blender 12 artifacts, one row from each catalog view.                                                        |
| App Engine and GitHub read-only checks                                              | Serving version and SQL exception confirmed; last successful API deploy SHA precedes normalized catalog merge; latest CI run has zero jobs. |

This audit did **not** deploy or change production, run load or accessibility testing, validate every CDN object, inspect Vercel project settings outside the repo, or prove the source API against a live Neon connection. Local findings include uncommitted work and may differ from `main` or the deployed sites. Recheck the P0 endpoints and CI after fixes rather than treating this report as a release approval.

## Agent instructions for the next audit

- Record the new assessment date, branch, commit, and working-tree state. Preserve unrelated user changes and distinguish checked-out source, `main`, and deployed versions.
- Recheck the P0 paths first: API health, both catalog roots, branch `latest` routes, one archive redirect per project, and SACR checksum. Capture HTTP status, response shape, and any App Engine exception without logging secrets.
- Confirm which App Engine version serves traffic and which commit the latest successful API deployment used. Verify that catalog rows and views exist in Neon; compare expected counts with current release history rather than assuming today's counts remain fixed.
- Inspect recent GitHub Actions runs for actual job execution and results. Confirm the main-branch ruleset requires the intended checks, then run the workspace build, typecheck, lint, and tests through `npx nx`. Separate sandbox or tooling failures from source failures.
- Check whether the current business and portfolio builds are deployed to their intended domains. Visit key routes, verify unknown-route status, and compare rendered content with the repository; test the catalog UI and download flow when implemented.
- Reassess database migration validation, release publishing authentication, R2 upload verification, secret rotation, CORS, monitoring, security headers, and dependency advisories against the code and deployed configuration then in use.
- Update each finding's priority and state with dated evidence. Mark a finding resolved only after its fix is verified in the relevant environment; add new findings and remove stale assumptions. Keep this verification record and its limits current.
- Leave production deployments, database writes, and other release actions outside the audit unless the user separately requests them.
