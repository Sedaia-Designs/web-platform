# Deployment completion plan

**Plan date:** 2026-10-13  
**Source of findings:** [Production readiness report](../READINESS_REPORT.md), reassessed 2026-10-12, plus repository configuration inspected for this plan.  
**Goal:** Serve the completed business and portfolio sites on their intended public domains, with a tested shared API, healthy catalog downloads, repeatable database and application releases, and working CI. Monitoring and full rollback automation follow core system readiness.

This is a plan, not a new production audit. The report's 2026-10-04 API, CI, and website observations are historical. The 2026-10-12 local Nx results do not establish current production behavior. Record fresh evidence before closing any item. Do not infer that a green `/v1/health` proves the catalogs work.

## Release boundaries and decisions

| Boundary | Decision and current repository evidence | Remaining confirmation before promotion |
| --- | --- | --- |
| Business site | **Decided:** deploy `apps/business` to `www.sedaia-designs.org`. Use `dev.sedaia-designs.org` only to test frontend functionality until production is ready. Keep the active site on `sedaia-designs.org` serving until cutover; then redirect apex to `www`. | Verify Vercel project/service and domain bindings, plus the current apex site's rollback path |
| Portfolio site | **Decided:** deploy `apps/portfolio` to `www.sakura-sedaia.com`. Use `dev.sakura-sedaia.com` only to test frontend functionality until production is ready. Keep the active site on `sakura-sedaia.com` serving until cutover; then redirect apex to `www`. Portfolio API calls use `https://api.sedaia-designs.org/v1`; no dedicated `/v1/portfolio` branch is planned because some functionality is shared with the business site. | Verify Vercel project/service and domain bindings, the API base URL in the production build, and the current apex site's rollback path |
| API | **Decided:** finalize and test shared `/v1` before the new frontends depend on it. An API refresh builds and deploys before the frontends; a frontend-only change does not publish a new API build. The current production apex sites do not depend on the API, so the API may be released independently when ready. The manual `Deploy API` workflow currently checks health only. All deployment paths are intended to become automatic in time. | Confirm serving version, source SHA, database schema, and the API-change detection rule; defer full rollback and monitoring design until core readiness |
| Database | **Decided:** the existing production sites do not depend on Neon. The new API/catalog flows do, so verify their schema before those flows go live. Neon hosts the largely complete database, and local development uses Neon. The user reports that all current tables except the Sedaia Rig Interfaces table are in use and feed catalog views. Production schema promotion requires the user's manual approval; migration and write tests use an isolated Neon branch. SQL files `001`–`014` have no ledger or runner; `003` is legacy-only. | Inventory actual table/view dependencies and compare live schema with the SQL files before choosing a baseline. Define a production recovery point and retention period before the first schema change. Decide whether the migration runner is a launch gate or follows verified schema readiness |
| Deployment paths | **Decided:** use an API-refresh path (API build/release, then affected frontends) and a frontend-only path (deploy affected frontends using the existing API). Keep deployment controlled through the first production cutover; automate all paths over time. `vercel.json` currently sets `git.deploymentEnabled: false`. | Define change detection, production branch, required checks, promotion mechanism, and eventual automation triggers |
| Release scope | **Decided:** the coordinated production release waits for the business frontend, portfolio frontend, and shared API to be finalized. The existing Neon database is largely complete but still needs schema and catalog verification. | Record acceptance of all three applications and the database verification in one release record |
| Artifact publishing | [Publishing design](../database/plans/release-publishing.md) is unimplemented. The timing of its automation is not specified by the frontend/API completion decision. | Confirm whether automated artifact publishing is a launch requirement or follow-on work; validate the existing manual content process if used at launch |

The `dev` subdomains are frontend test hosts until the production sites are ready. Test `/v1` thoroughly against a locally running API connected to Neon before any API deployment, including catalogs, redirects, checksums, error paths, and the browser proxy flow. Use an isolated Neon branch for tests that mutate schema or data. The current `dev` `/v1` rewrite points to the public API, so later checks there confirm frontend integration with that API but do not replace local API testing. The existing apex sites remain live through testing; change their routing only during cutover. The user approved the cutover on 2026-10-13; execute it once the stated release gates pass. Use one release record with the source SHA, migration IDs/checksums, App Engine version when changed, Vercel deployment IDs, domain routing, approver, and smoke results.

## Ordered work and exit gates

### 0. Establish a fresh baseline

1. Record date, branch, commit, dirty-tree state, and differences from `main`; preserve the existing edits to `READINESS_REPORT.md`.
2. Read-only check the serving App Engine version and deployed commit; query `/v1/health`, both `/v1/products/...` catalog roots, each branch's `latest` route, one download redirect per project, and SACR `/sha`. Capture status, response shape, redirect destination, and relevant error logs without secrets. Verify the public catalog views and current counts in Neon; treat historical 38/89/12 counts as comparison points, not fixed requirements.
3. Inspect recent GitHub CI runs for jobs and conclusions, the `Protect main` ruleset for required checks, and the latest successful API deploy. Check both public websites and `dev` hosts for deployed version, key pages, unknown-route status, and response headers.
4. Record each report finding as **confirmed**, **resolved with evidence**, or **unverified**. Reassign P0 only for a current failure.

**Exit:** A dated environment matrix identifies source SHA versus deployed version for API and both sites, the actual CI failure mode, and any current production incident. If a catalog currently fails, prioritize its repair before site promotion.

### 1. Restore trustworthy CI and merge protection

1. Diagnose the historical GitHub Actions `startup_failure` using a fresh run and GitHub's workflow diagnostics. Fix the actual cause. Ensure a PR run starts jobs and completes.
2. Make CI install Java 21 before API targets. Run workspace sync check, lint, build, typecheck, and tests through `npx nx` in CI; the current `.github/workflows/ci.yml` uses `pnpm nx` and has no explicit Java setup. Keep the root ESLint check covered. Ensure the job/check name stays stable.
3. Add the successful CI check to the main ruleset only after it has run reliably on a PR. Verify a failing check blocks merge. Run the same Nx targets locally without Nx cache for a release candidate and save results.

**Exit:** A real PR shows all expected jobs and green checks; main requires the check; an intentionally failing check cannot merge. The local candidate gate is green. Do not treat the 2026-10-12 result as the later release candidate result.

### 2. Make database changes reproducible

1. Inventory the live tables, views, and dependencies. Verify the user's account that the Sedaia Rig Interfaces table is unused and the other tables feed active catalog views; do not drop or retire a table on that assumption alone. Reconcile the live schema against `001`–`014` before marking any file applied. Treat `003_split_plugin_artifacts.sql` as a legacy conversion rather than a fresh-install migration.
2. Choose and document a reviewed baseline from that comparison. Verify both public views, expected columns such as SACR `buildKey`, ordering, CDN paths, row integrity, and referential checks. Determine the Neon recovery mechanism and retention before the first production schema write; its precise form is still undecided.
3. Implement [migration validation](../database/plans/migration-validation.md): a ledger with numbered migration IDs/checksums, duplicate and mutation rejection, fresh-schema replay, and a production-like schema test. Separate mutable catalog seeds from immutable schema migrations. Decide whether this runner must be finished before first cutover or can follow a verified no-change schema baseline.
4. Run migration and write validation on isolated Neon branches; keep production credentials out of PR jobs. Production schema promotion is a separate manual step requiring the user's approval before API code that needs it. Record approved migration IDs, checksums, before/after counts, and view queries.

**Exit:** The schema and catalog views required by the new API are verified; a production baseline and recovery point are documented before any schema write; migration and write tests use isolated Neon branches; any production schema promotion has the user's manual approval. If the runner is deferred, record that exception and its follow-up gate. No migration is applied merely by deploying the frontend.

### 3. Finish the public experience and API contract

1. Replace the business software showcase's “Project 1/2/3” cards with real projects and correct destinations. Finish the products and creations indexes and replace starter copy on the 404 route. Confirm contact and legal routes remain accurate. Check portfolio content and metadata against intended launch copy; confirm its deployed version independently.
2. Before deployment, exercise both business product pages locally through the same-origin `/v1` proxy to a local API backed by Neon. Use an isolated Neon branch for write tests. Test catalog load, branch/version/build selection, `buildKey` mapping, redirects, CDN response, filename and checksum display where offered, error and empty states, and narrow/mobile layouts. Cover keyboard use, focus, alt text, and basic contrast on launch routes. Verify an unknown path returns the intended 404 page and HTTP status where the hosting setup permits.
3. Verify the current `/v1/products/...` contract end to end: `Application.kt` mounts `routes/products/Routes.kt` under `/v1`, and the business helpers request that path. The historical audit and parts of `apps/api/README.md` still describe `/v1/project/...`; update stale route documentation and tests, then inspect the resolved proxy request and actual API response. Do not rely on unit tests alone.
4. Check asset locality and licensing: public images/fonts must be local or use approved Sedaia domains. Resolve root MIT metadata versus tracked license intent and remove starter metadata. Check security headers, CORS allowlist, and browser console errors on the actual candidate hosts.

**Exit:** Content owner accepts every launch route; both product download paths work in the browser through preview and public API; no starter or placeholder content remains; expected 404 behavior and core accessibility checks pass.

### 4. Complete core deployment checks

1. Extend API deploy smoke tests beyond health: both catalog roots, `latest` routes, representative redirects, and SACR checksum. Add a database-backed integration or preview-environment test so a missing view/table fails before production traffic. Make deployment report the built SHA and App Engine version.
2. Keep immediate post-deploy catalog and frontend smoke checks in the core release path. Defer sustained 5xx alert routing, broader uptime monitoring, Secret Manager rotation improvements, and full rollback exercises until the core system is ready; track them as follow-on work.
3. Reassess current dependency advisories and build/CI exposure. Verify HTTPS, canonical-domain behavior, caching for static assets versus catalog responses, response headers, and CDN objects used by representative releases.
4. Document how to create Vercel preview deployments for both services, verify domain-to-service routing, and promote the exact tested deployment. Keep automatic Git deployments disabled through the first verified production cutover. Then configure automatic deployment for the designated production branch behind required CI checks; add a tested rollback procedure in the follow-on operations phase.

**Exit:** A deployed candidate's diagnostics identify version and SHA; immediate smoke checks detect a catalog failure; both Vercel services have a verified promotion path. Deferred monitoring and rollback work remains tracked.

### 5. Rehearse, promote, and verify

1. Freeze a release candidate SHA. Run the uncached Nx gate and the required CI check. Validate database migrations and catalog data on an isolated production-like Neon branch. If the release includes a production schema change, first establish the agreed recovery point and obtain the user's manual schema-promotion approval.
2. Select the deployment path. If the API needs a refresh, deploy its candidate before the affected frontends and verify the complete API smoke matrix against the serving version. If changes are frontend-only, retain the serving API version and do not publish an API build. The API can also be released independently while the current apex sites remain active. Stop if an expected route, redirect, checksum, or view fails.
3. Deploy both static sites to their `dev` frontend test hosts from the same candidate. Walk the business and portfolio route matrix; verify proxy, downloads, responsive layout, console, metadata, and domain routing. Capture deployment IDs. Keep the two active apex sites serving.
4. Under the user's 2026-10-13 cutover approval, promote the exact verified deployments to the `www` production domains in a coordinated window once all gates pass. Once each `www` site passes public smoke checks, redirect its apex domain to `www`; preserve the previous apex routing for rollback. Recheck DNS/TLS, canonical redirects, both home pages, product pages, catalog flows, unknown routes, CDN redirects, and monitor signals from an external client. Observe for an agreed period before closing the release.
5. After the production cutover is verified, enable and test automatic Git deployment for both sites using the designated production branch and required CI checks. Add conditional API deployment automation when its change detection and API-first ordering are ready. Record the first automatic deployment for each path.

**Exit:** The release record contains links or logs for each gate, the public domains serve the intended versions, no release-blocking errors appear during observation, and a responsible owner signs off.

## Stop and recovery rules

Stop promotion on a failed required CI check, migration checksum mismatch, missing public catalog view, broken download redirect, incorrect site routing, or newly failing production catalog. Do not mark a finding resolved because a source fix exists.

During the core release, stop on failed smoke checks and retain the previous App Engine and Vercel deployment identifiers and former apex routing so an incident can be escalated without losing the last known good state. The detailed rollback procedure and exercise are postponed until the core system is ready. Database recovery remains a reviewed restore or forward-fix decision: schema and catalog writes may not be safely reversible. Preserve a pre-release Neon recovery point and avoid destructive automatic down-migrations.

## Follow-on work after launch

Complete operational monitoring for catalog failures, sustained 5xx, database connectivity, and site availability; assign alert recipients and response ownership. Document and exercise App Engine traffic rollback, Vercel deployment restore, apex routing restoration, and Secret Manager credential rotation. These tasks are postponed until core system readiness and remain open in the release record.

Automated release publishing is a separate project unless the launch decision above makes it a blocker. Implement the authenticated, idempotent API and R2 verification described in [the publishing plan](../database/plans/release-publishing.md), test on disposable Neon/R2 resources, then trial a protected manual workflow from each product repository before enabling tag-driven publication. Keep archive credentials server-side and verify exact size and full SHA-256 before catalog rows become public.

Update the [readiness report](../READINESS_REPORT.md) after deployment with dated, environment-specific evidence and remaining P2 work. Preserve its historical audit as history, and explicitly mark any issue still unverified.
