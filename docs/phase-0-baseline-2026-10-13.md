# Phase 0 environment baseline — 2026-10-13

This is a read-only baseline. It does not close the phase 0 exit gate. Public HTTP and production database access were unavailable from this session; no current production incident is confirmed by these observations.

## Source and local state

| Item | Observation |
| --- | --- |
| Branch | `business-buildout`, tracking `origin/business-buildout` |
| HEAD | `827df066c913e9e50531ca9c790e7737a33dafc5` (2026-10-12 12:57:49 CDT) |
| Difference from local `main` | 130 commits ahead; the branch includes application, API, database, and deployment changes. This is a local comparison, not a statement about current remote `main`. |
| Dirty tree at start | `READINESS_REPORT.md` modified; `docs/` untracked, including the deployment plan. The report edits, described by the user as primarily whitespace, were preserved. |

## Environment matrix

| Surface | Source SHA and serving version | Fresh evidence | Status |
| --- | --- | --- | --- |
| API (`api.sedaia-designs.org`) | Serving App Engine version and deployed SHA unknown. The 2026-10-04 report recorded version `20261005t014017`; this is historical. | `curl` could not resolve the host; the web fetch tool could not open `/v1/health` or either `/v1/products/...` root. | Unverified |
| Business (`www.sedaia-designs.org`) | Serving SHA and deployment unknown. | The shared Vercel `web-platform` project has `dev.sedaia-designs.org` verified, but no `www` binding in its domain listing. Public HTTP fetch failed. | Unverified |
| Portfolio (`www.sakura-sedaia.com`) | Serving SHA and deployment unknown. | The shared Vercel `web-platform` project has `dev.sakura-sedaia.com` verified, but no `www` binding in its domain listing. Public HTTP fetch failed. | Unverified |
| Shared Vercel project | Production deployment `dpl_8utHNQKonnShUp6fs8nStfMu7PUp`, SHA `433ac2330a40d8f5be4c1bceb5c6a1ffe0d50383`, state `READY`; a later deployment `dpl_EciGYMRLDG76FcvADxF3zyDso99o`, SHA `a65cd970f7163ec661b7408ba18072b46eb89b48`, is `READY` with no production target. | Vercel project and deployment listings. Domain listing contains the two `dev` hosts and Vercel host only. This does not prove which content either `dev` domain currently serves. | Confirmed configuration; serving content unverified |
| Neon | Live schema, public views, and counts unknown. Historical comparison points: SACR 38 releases / 89 artifacts, Blender Development 12 artifacts. | No read-only production database connection available in this session. | Unverified |

## CI and findings

The historical CI run `37253585773` still has zero jobs in the GitHub connector response. No workflow runs were returned for local HEAD, which does not establish the state of recent remote runs. The current `Protect main` ruleset, latest successful API deploy, and current CI failure mode remain unverified.

| Historical report finding | Phase 0 classification | Reason |
| --- | --- | --- |
| Blender Development production catalog failure (former P0) | **Unverified** | No fresh public catalog response, App Engine version, or logs. Do not carry the P0 label forward as a current incident without evidence. |
| GitHub CI `startup_failure` and missing required check (former P0) | **Unverified** | Historical run has zero jobs; current runs and ruleset were not obtained. |
| Local quality gate failures | **Resolved with local evidence** | The 2026-10-12 readiness reassessment records an uncached Nx run reported green; no new candidate gate was run in phase 0. |
| Business download proxy and catalog flow | **Unverified** | Source path is `/v1/products/...`; browser and public response were not observed. |
| Business placeholder content | **Confirmed in source** | The 2026-10-12 source reassessment identifies placeholder cards and routes; this baseline made no content change. |
| Portfolio deployed state | **Unverified** | Vercel configuration does not identify the current public page content. |
| Database migration ledger and deployment path | **Confirmed in source/configuration** | The plan and repository record no runner; the shared Vercel project and `dev` domain bindings are present. Production promotion details remain unverified. |

## Checks needed to close phase 0

1. From a networked environment, capture HTTP status, response shape, headers, and redirect destination for `/v1/health`, both catalog roots, SACR `release/latest`, Blender Development `canary/latest`, a representative download per product, and SACR `/sha`. Choose redirect paths from the returned live catalog rather than assuming historical artifact names.
2. Read App Engine serving traffic/version, deployed SHA, and relevant error logs. Query Neon public views and current counts using read-only access; record view column and row checks without credentials.
3. Inspect recent GitHub Actions runs and jobs, `Protect main` required checks, and the latest successful `Deploy API` run. Record the actual current CI failure mode.
4. Probe both apex, `www`, and `dev` sites for key pages, unknown-route status, response headers, deployed version, and current routing. Reclassify each historical finding using those fresh results.

Promotion remains stopped until the phase 0 exit gate identifies serving versions and current catalog/CI status.

## Fresh checks from the `codex:phase0` tmux window (2026-10-13 17:28–17:31 UTC)

These results supersede the earlier access-limited observations above. Logs are in `/tmp/sedaia-phase0-checks.log`, `/tmp/sedaia-phase0-followup.log`, and `/tmp/sedaia-phase0-final-probes.log`. The first tmux attempt had a shell variable error and produced no HTTP checks; the corrected run produced the results below.

| Surface/check | Result |
| --- | --- |
| App Engine serving version | GCloud project `sedaia-platform-api`, service `default`, version `20261005t014017` at 100% traffic. Version creation time `2026-10-05T01:40:52Z`. Its source SHA remains unverified. |
| API health | `/v1/health` 200, `{"status":"ok"}`. |
| New API path | Both `/v1/products/sakura-character-rig` and `/v1/products/blender-development`, plus SACR `release/latest` and Blender `canary/latest`, return 404 `API route not found`. This is the old deployment's route contract, not evidence that the current source fails. |
| Legacy SACR | `/v1/project/sakura-character-rig` 200 JSON; `release/latest` 200 JSON. `release/R7/7.4.1/Standard` returns 302 to `https://assets.sedaia-designs.org/blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Standard.zip`. The matching `/sha` returns 200 and a 64-character SHA-256 string. CDN object response was not checked. |
| Legacy Blender Development | `/v1/project/blender-development` and `/canary/latest` both return 500 with `internal_error`. **Confirmed current production API failure, P0 for API readiness.** A representative Blender download cannot be selected while its catalog fails. A seven-day `gae_app` severity query and one-day URL query returned no matching log rows; root cause is not newly established. |
| Business public hosts | Apex returns 308 to `www`; `www` home returns 200 and an unknown path returns 200. `dev` home returns 200 with title `Solid App`; an unknown path returns Vercel 404. |
| Portfolio public hosts | Apex returns 308 to `www`; `www` home returns 200 with title `Sakura Sedaia` and an unknown path returns Vercel 404. `dev` home returns 200 with title `Solid App`; an unknown path returns Vercel 404. |
| GitHub and Neon | The unauthenticated GitHub Actions API returned `Not Found`. Current runs, ruleset, and latest successful API deploy remain unverified. No live Neon view/count query was possible. |

The API failure takes priority before site promotion. The current website responses and `dev` titles also need deployment-ID mapping and route/content checks; a 200 home response alone does not establish the intended build. Do not change production routing based on this baseline.
