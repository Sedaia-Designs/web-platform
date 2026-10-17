# Production readiness: remaining work

The business and portfolio sites and shared API were deployed on 2026-10-16. The [apex rollout record](docs/apex-rollout-2026-10-16.md) contains the release evidence, serving versions, and rollback targets. This file tracks work that remains open; it is not a fresh production audit.

## Public experience

- Finish or intentionally hide the under-construction business routes: the [products index](apps/business/src/routes/products/index.tsx), [creations index](apps/business/src/routes/creations/index.tsx), and [renders page](apps/business/src/routes/creations/renders.tsx). Verify the renders gallery after its data loads and exercise its interactions. The renders API and sampled image objects passed dev checks, but the gallery itself was not confirmed to finish rendering.
- Replace the `Solid App` title in [Document.tsx](apps/business/src/Document.tsx) and the starter title, copy, and external documentation link in the [404 route](apps/business/src/routes/[...404].tsx). Verify unknown-route behavior on the deployed host.
- Exercise the business download controls end to end in a browser, including catalog selection, redirects, filenames, and checksums. Check contact and other public user flows, mobile layout, keyboard access, focus, alt text, and basic contrast. The rollout smoke checks covered API routes and page rendering, not these interactions.
- Add meaningful route or browser coverage for the portfolio and the business download flow. The portfolio currently has no test target.

## Operations and recovery

- Exercise API deployment failure and traffic restoration, and document and test restoration of the previous Vercel deployment and domain routing. The API workflow captures the prior traffic split and has a restore step, but that path has not been exercised. Use the rollback targets in the rollout record.
- Monitor the daily database backup job and verify recovery when the Mac, Docker, project SSD, or Proton Drive sync is unavailable. Use the [database release procedure](database/README.md) for future schema changes; automated validation on disposable Neon branches remains follow-on work.
- Add sustained API/catalog and site availability monitoring, 5xx and database connectivity alerts, named recipients, and response ownership. Check production security headers and load behavior.

## Maintenance and conditional work

- Recheck dependency advisories and triage affected build inputs. The previous audit's counts were point-in-time results and have not been refreshed for this report.
- Bound `GET /v1/creations/renders/latest/{n}` in [Routes.kt](apps/api/src/main/kotlin/routes/creations/Routes.kt). It currently accepts any nonnegative `n` and loads and sorts the catalog before taking that many entries; production impact has not been measured.
- Validate link schemes before the shared [Markdown renderer](packages/ui/src/lib/parsers/markdown.tsx) receives database or user-authored content. The reviewed call sites supplied authored static strings, so this is conditional hardening rather than a confirmed exploitable path.
- Decide when to implement the separate [artifact publishing plan](database/plans/release-publishing.md). Its authenticated publishing API and automation are still planned work.
