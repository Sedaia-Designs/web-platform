# Run log: marketplace-listings-plan.md

## Step 4a: Error and Missing states (2026-12-13)

Model: sonnet (`plan-step-executor`). A risky part: it rewrites the `017`
migration and step 3's failure write.

Before delegating: the user decided that a failed sync shows **Missing**
(not found) or **Error** (anything else) on the panel and the site, that a
listing is saved while its platform is down (shown as Error), and that a
project edit removing a mapped branch is refused 409. The orchestrator read
"products configured with a marketplace listing will show on both" as also
showing `unavailable` listings on the site; flagged to the user.

Goal: a listing whose last sync failed is stored and shown with state
`missing` or `error`, on the admin side and in the public catalog, and every
non-hidden listing that has a state appears in `release_catalog`.

Agent report (summary as given):

- Types: `SnapshotListingState`; `ListingState` adds missing and error;
  `ProductListing` a union per state, non-null snapshot and page URL for
  live, pending and unavailable.
- 017: state CHECK with five values; `release_listings_synced` replaced by
  `release_listings_snapshot_has_state_and_page_url` and
  `release_listings_snapshotless_state_is_failure`; view filter
  `NOT hidden AND state IS NOT NULL`. Runner checks to match.
- `writeSyncFailure` takes `{ message, state, pageUrl }`; cron.ts sets
  missing for `not_found`, error otherwise, with `pageUrlFromFields`.
- `productListing` accepts the new states.
- Tests: assertions for the old behaviour (gone → unavailable, kept state
  on an outage, unavailable refused by the products schema) replaced, as the
  user's decision requires; new cases for never-synced failures, null page
  URL, the constraints and `catalogChanged`.
- Docker was down: used a throwaway Homebrew PostgreSQL 18 on port 55432.
  `api-worker:test-db` points at the shared dev DB, so ran `vitest run
  db.test` with `TEST_DATABASE_URL`.
- Pre-existing failures it didn't touch: `@sedaia/lib:test` (empty
  `duration.test.ts`, "No test suite found") and `database:eslint:lint`
  (`no-undef` for `fetch` and `Buffer` in `database/dev/seed-render-states.mjs`).

Review: read the diff; the design matches the brief. Reflowed two doc
comments that ran past the line width (cron.ts, products/schemas.ts). Ran
typecheck, lint and tests for api-worker, `@sedaia/lib`, `@sedaia/types` and
database (only the two pre-existing failures), then all migrations,
`verify-catalog` and the DB specs (18 passed) on a throwaway PostgreSQL 18
in the scratchpad, stopped afterwards.
