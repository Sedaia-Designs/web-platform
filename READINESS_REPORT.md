# Production readiness: remaining work

The business and portfolio sites and shared API were deployed on 2026-10-16. The [apex rollout record](.scratchbook/archive/docs/records/apex-rollout-2026-10-16.md) contains the release evidence, serving versions, and rollback targets. This file tracks work that remains open; it is not a fresh production audit.

## Public experience

- Finish or intentionally hide the under-construction business routes: the [creations index](frontends/business-svelte/src/routes/creations/+page.svelte) and [renders page](frontends/business-svelte/src/routes/creations/renders/+page.svelte). Verify the renders gallery after its data loads and exercise its interactions. The renders API and sampled image objects passed dev checks, but the gallery itself was not confirmed to finish rendering.
- Verify unknown-route behavior of the [error page](frontends/business-svelte/src/routes/+error.svelte) on the deployed host.
- Exercise the business download controls end to end in a browser, including catalog selection, redirects, filenames, and checksums. Check contact and other public user flows, mobile layout, keyboard access, focus, alt text, and basic contrast. The rollout smoke checks covered API routes and page rendering, not these interactions.
- Add meaningful route or browser coverage for the business download flow.

## Operations and recovery

- Exercise API deployment failure and traffic restoration, and document and test restoration of the previous Vercel deployment and domain routing. The API workflow captures the prior traffic split and has a restore step, but that path has not been exercised. Use the rollback targets in the rollout record.
- Backups run daily on the [sedaia-backup](services/backup-worker/README.md) Worker into a private R2 bucket, and the uptime monitor alerts when the newest archive is over 36 hours old. Still open: rehearse a restore from an R2 archive after deploy. A broken backup Worker does not alert by itself. Use the [database release procedure](database/README.md) for future schema changes; automated validation on disposable Neon branches remains follow-on work.
- Add sustained API/catalog and site availability monitoring, 5xx and database connectivity alerts, named recipients, and response ownership. Check production security headers and load behavior.

## Maintenance and conditional work

- Recheck dependency advisories and triage affected build inputs. The previous audit's counts were point-in-time results and have not been refreshed for this report.
- Bound `GET /v1/creations/renders/latest/{n}` in [creations.ts](services/api-worker/src/v1/routes/creations.ts). It currently accepts any nonnegative `n` and loads and sorts the catalog before taking that many entries; production impact has not been measured.
- Decide when to implement the separate [artifact publishing plan](.scratchbook/archive/docs/plans/release-publishing.md). Its authenticated publishing API and automation are still planned work.
