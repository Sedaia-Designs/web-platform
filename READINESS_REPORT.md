# Production readiness report

**Assessment:** 2026-10-15 18:56 CDT (America/Chicago)

**Repository checkout:** `business-buildout` at `d0724d4`

**Working tree at assessment:** one uncommitted typo correction in `apps/portfolio/src/components/sections/render-projects-article.tsx`; this report was then replaced at the user's request.

**Verdict:** **Not ready for a coordinated production rollout.** Local build and quality gates pass. The production portfolio host routing has since been corrected in source, while deployment, production database state, and live user flows remain unverified.

**2026-10-15 follow-up:** Added explicit portfolio rules for `sakura-sedaia.com` and `www.sakura-sedaia.com` in `vercel.json`. The site is hosted by Vercel; Cloudflare hosts the `sedaia-designs.org` domain while Vercel serves that site's source. This resolves the source routing gap. Deployment and live hostname responses have not been verified.

**Release-control follow-up:** The API deployment now waits for a successful full CI push run on its exact commit, rejects a stale `main` commit, and captures the previous App Engine traffic split for restoration if deployment or smoke checks fail. GitHub's live `Protect main` ruleset now requires the CI `main` check with an up-to-date branch, and the `Production` environment permits only `main`. With user approval, the Sedaia-Designs organization Actions allowlist now permits `pnpm/action-setup@v6` while retaining its previous entries; both workflows use that action and pnpm caching. A new CI run and a live deployment/rollback exercise remain unverified.

This is a fresh assessment of the current checkout. Earlier production observations in the previous report were not independently rechecked and are not carried forward as current findings.

## Scope and method

Reviewed all six Nx projects, API and frontend routes, Vercel and GitHub Actions configuration, database release documentation, public asset handling, and the dependency lockfile. Ran the available local build, test, typecheck, lint, workspace synchronization, and package advisory checks. Source review focused on reachable endpoints, input handling, rendering sinks, credentials, and release controls. This was a single-pass source assessment, not a penetration test or a verification of deployed infrastructure.

## Release blockers and priority findings

| Priority | Finding | Evidence | Required release action |
| --- | --- | --- | --- |
| **Resolved in source — production portfolio routing** | The portfolio previously had only a development host rule, so the catchall would route the production host to business. Explicit rules now send `sakura-sedaia.com` and `www.sakura-sedaia.com` to portfolio. | `vercel.json` production host rewrites | Deploy the configuration and verify both hostnames serve the portfolio; source validation alone does not prove the live route. |
| **Configured — API release control** | Deployment now waits for successful CI on the same SHA, verifies that SHA is still `main`, and restores the previous App Engine traffic split when deployment or smoke checks fail. The live ruleset requires the CI `main` check, the live Production environment is limited to `main`, and the organization allowlist permits the pinned pnpm setup action. | `.github/workflows/api-deploy.yml`; `.github/workflows/ci.yml`; GitHub ruleset, environment, and Actions policy read back on 2026-10-15 | Verify a new CI run and rollback behavior after these workflow changes reach GitHub. Earlier CI runs ended in `startup_failure`; the allowlist fix has not yet been exercised by a new run. |
| **Completed — database release control** | The transactional runner and checksum ledger passed disposable PostgreSQL and isolated Neon rehearsals. After explicit approval, a fresh production `main` dump was restored in isolated PostgreSQL 18 and its Proton copy verified uploaded. Production was baselined through `014` and `015` applied. The final 14 ledger entries match the historical manifest, with no `003` or pending migration. Catalog counts, checks, and view digests remained unchanged. The local backup job retains five Mac archives; Neon history remains six hours without provider snapshots. | `database/migrate.mjs`; `database/test-run/production-release-decision.md` | Monitor the backup job and verify later releases through the same backup, rehearsal, approval, and migration procedure. Automated PR branch validation and live API deployment checks remain separate work. |
| **P1 — product completion** | Several business routes still render under-construction sections; the software showcase includes a `Project 2` placeholder. The business document and 404 route retain `Solid App` starter copy. | `apps/business/src/components/sections/shared/placeholder.tsx`; `apps/business/src/routes/creations/index.tsx`; `apps/business/src/routes/products/index.tsx`; `apps/business/src/components/sections/index/software-showcase.tsx`; `apps/business/src/Document.tsx`; `apps/business/src/routes/[...404].tsx` | Finish or intentionally hide these routes and replace starter metadata before a full public launch. |
| **P2 — coverage gap** | The portfolio has build, typecheck, and lint targets but no test target. The local suite therefore does not exercise its rendered routes or navigation. | Resolved `npx nx show project @sedaia/portfolio --json` targets | Add meaningful route or browser checks for the production portfolio and business download flow. |

## Security and resilience findings

| Priority | Finding | Impact and qualification | Action |
| --- | --- | --- | --- |
| **P1 — dependency maintenance** | `pnpm audit --json` reported **19 advisories: 11 high, 8 moderate, 0 critical**. Every reported finding was classified `dev: true`; this is exposure in the build/development graph, not evidence of a vulnerable deployed runtime dependency. Affected packages include `smol-toml`, `brace-expansion`, `axios`, `braces`, and `sprintf-js`. | Triage the advisory paths and affected build inputs, update the toolchain or transitive packages, and rerun the audit. Treat the count as a point-in-time registry result. |
| **P2 — public endpoint resource bound** | `GET /v1/creations/renders/latest/{n}` accepts any nonnegative integer and reads, parses, sorts, and serializes the catalog per request. The current catalog size and production impact were not measured. | Cap `n`, reject out-of-range values, and consider a database-side limit if the catalog grows. See `apps/api/src/main/kotlin/routes/creations/Routes.kt:32-42`. |
| **Conditional — unsafe future content source** | The shared Markdown parser accepts arbitrary link destinations and the renderer assigns them to `href` without a scheme allowlist. Current observed call sites supply authored static strings; no attacker-controlled input path was established in this review. | Validate allowed URL schemes before using this component for database or user-authored Markdown. See `packages/ui/src/lib/parsers/markdown-parser.ts:113-123` and `packages/ui/src/lib/parsers/markdown.tsx:20-27`. |

No confirmed remotely exploitable vulnerability was established from the current public input paths. The API uses prepared statements for the inspected catalog queries, a narrow CORS host list, generic 500 responses, and Secret Manager fallback for its database credential. These controls do not replace live authorization, infrastructure, or dependency verification.

## Verification record

| Check | Result |
| --- | --- |
| `NX_ISOLATE_PLUGINS=false npx nx run-many -t build test typecheck eslint:lint --skipNxCache --parallel=3` | **19 applicable frontend/shared targets passed.** API build and test could not start in the sandbox because Gradle could not create its cache lock. This was an environment restriction, not a source failure. |
| `NX_ISOLATE_PLUGINS=false npx nx run-many -p api -t build test --skipNxCache` with permitted Gradle cache/socket access | **Both API targets passed.** Nx cache was skipped; Gradle may still reuse its own incremental outputs. |
| `NX_ISOLATE_PLUGINS=false npx nx sync:check` | Passed; generated workspace files up to date. |
| `npx eslint eslint.config.mjs .github` | Passed. |
| `pnpm audit --json` | Failed the advisory gate: 11 high, 8 moderate, all reported through development dependencies. |
| `git diff --check` | Passed after the typo correction. |
| `NX_ISOLATE_PLUGINS=false NX_DAEMON=false npx nx run database:test --skipNxCache` | Passed: 7 focused migration tests. |
| `NX_ISOLATE_PLUGINS=false NX_DAEMON=false npx nx run database:eslint:lint --skipNxCache` | Passed. |

The database unit checks validate the runner's file ordering, checksum and
history rejection, idempotent planning, and retry behavior. The fresh path was
then rehearsed against disposable PostgreSQL 16.15. `database:validate-migrations`
passed its view and catalog assertions; `check` and a second `apply` found no
pending files. A separate synthetic legacy fixture also passed the `003`
conversion and catalog checks, preserving both representative artifact rows.
See `database/test-run/rehearsal.md` and
`database/test-run/legacy-fixture-rehearsal.md` for commands and evidence.
The production-like existing path also passed on an isolated Neon child branch.
The branch had no ledger and intentionally lacked three retired project import
tables. It was baselined through `014`; `015` safely retired those empty tables
and catalog checks passed. See `database/test-run/production-like-rehearsal.md`.
The old individual seed migrations have since been compacted into a checked
fresh baseline and historical checksum/upgrade manifest. Disposable database
rehearsals confirmed equivalent catalog data, existing-ledger validation, and
the legacy conversion stop at nonempty `015`.
The compact fresh baseline also passed on disposable PostgreSQL 18, matching
the Neon project's major version.
The production read-only inventory is recorded in
`database/test-run/production-main-inventory.md`. A production dump was
restored successfully in a disposable PostgreSQL 18 container; see
`database/test-run/production-backup-verification.md`. A matching second copy
was confirmed uploaded to Proton Drive. A local daily backup job is installed;
its future runs depend on the Mac, Docker, project SSD, and Proton Drive sync.
A fresh release-time backup, explicit approval, production baseline through
`014`, and `015` application completed on 2026-10-16 UTC. The
[`production release record`](database/test-run/production-release-decision.md)
contains the backup hash, preflight inventory, operations, and final ledger
and catalog verification. No API or frontend deployment occurred with the
database operation.

The only retained code correction from this assessment changes `fetchApi utiity` to `fetchApi utility` in a portfolio source comment. A route declaration regenerated during the build was restored to its original content; no generated-file change remains.

## What remains unverified

- Serving Vercel project configuration and actual responses for the production and development hostnames.
- A new GitHub Actions run using the updated workflows, App Engine serving version, and a deployment/rollback exercise. The required CI check and main-only Production branch policy were verified in GitHub settings on 2026-10-15; no required reviewer is configured.
- Live API health, both catalog roots, latest routes, redirects, checksums, CDN object availability, and the browser download flow through `/v1`.
- Ongoing backup job reliability and recovery readiness if the Mac, Docker, external project SSD, or Proton sync is unavailable. The production baseline and `015` are applied and verified; future schema changes require their own release checks.
- Accessibility, load behavior, security response headers, and alerting in the deployed environment.

These are release checks, not claims that the deployed systems are failing. Verify the hostname routing and API release controls in the actual environments before approving rollout.
