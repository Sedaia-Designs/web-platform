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

## Step 4b, first attempt (2026-12-13)

Model: sonnet. One brief for all of 4b. The user stopped it: it seemed
frozen. It left no changes. Relaunched as two briefs (4b-1 SQL, 4b-2
routes), with rules against watch mode, the `test-db`/`dev-*` targets and a
foreground `postgres`.

## Step 4b-1: listing SQL and project changes (2026-12-13)

Model: sonnet (`plan-step-executor`).

Goal: every query the listing routes need exists in `listings/sql.ts` with
DB specs; project responses carry listing badges; a project edit can't
remove a branch a JetBrains listing maps.

Agent report (summary as given): the queries listed in the plan's 4b-1 note;
`ReleaseListingResponse`, `ReleaseListingBadge`; `projectJson` listings;
`listingConflictMessage`; audit actions; project PATCH 409 via
`mappedBranchKeys` (branch removal with releases is refused by the FK
`releases_project_id_branch_key_fkey`, but a mapping has no constraint, so
it's checked in code after the stale and locked checks, before
`consumeDanger`). `listings: []` added to the project fixtures in
`releases.test.ts` and `builds.test.ts`. The DB spec's `afterAll` now
cleans every `e2e-listings-<suffix>%` project. 926 tests passed, 26 DB
specs passed on a throwaway PostgreSQL 18. Asked: do the listing routes
need the mapped-branch check? (No: they check unknown branches under
`lockProject`.)

Review: diff read; reflowed two doc comments (listings/sql.ts header,
projects.ts). Ran api-worker typecheck, lint and tests (36 files pass), and
all migrations, `verify-catalog` and the DB specs (26 passed) on a throwaway
PostgreSQL 18 in the scratchpad, stopped afterwards.

## Step 4b-2: listing routes (2026-12-13)

Model: sonnet (`plan-step-executor`).

Goal: the admin API serves and edits a project's marketplace listings under
/v2/admin/releases, syncing with the platform on save and on Check now.

Agent report (summary as given): `listings/routes.ts` with the seven routes
and `listings/save.ts`; `pageUrlFromFields` moved to `save.ts` (not
`sync.ts`, which cron.test.ts mocks whole); `SYNC_ERROR_MAX_LENGTH`
exported; `unprocessable()`, `purgeListingsCatalog`, `staleRow('listing')`;
schemas; `ReleaseListingDetail`; three new `ReleaseErrorCode`s. 981 tests
passed (55 in routes.test.ts). Deviations it reported: `lockProject` called
with the read project's `updatedAt` and its `current` ignored (only its
branches are used); the early PATCH stale check compares milliseconds, with
the locked check deciding; field equality after registry parsing; field
refusals audited with their own reasons; `superseded: true` on a Check now
that lost to an edit; a `platform` in a PATCH body is stripped, not refused;
a no-op PATCH is audited but writes and purges nothing. No questions.

Review: read routes.ts, save.ts and the shared-file diffs. Checked the
sudoer guard on every write, no fetch inside a transaction, the stale and
re-check paths, purge conditions and audits; the specs cover the 403s, the
three 422s, the save-while-down path, xmlId fill and Check now's three
outcomes. Accepted the deviations. No changes needed. Ran Prettier and
api-worker typecheck, lint and tests (37 files pass).

## Step 5: Panel: the Marketplaces fieldset and badges (2026-12-13)

Model: sonnet (plan-step-executor).

Goal: on an existing project's settings page, a sudoer can add, edit, hide,
reorder, Check now and remove marketplace listings in a Marketplaces
fieldset, each row saving on its own against the step-4 API; and the
projects page cards show a badge per listing.

Decided with the user before delegating: chips Live, Pending approval,
Unavailable, Missing, Error, Not synced (sync message under Missing and
Error); channel map as one row per saved branch with Publish and a channel
box; Unavailable gives no platform reason; hidden listings' badges are
dimmed with a Hidden mark.

Agent report: done as briefed. Types, API calls and queries, pure helpers
with specs, `MarketplacesFieldset`, `ListingRow`, `NewListingRow`,
`ListingFields`, `ListingStateChip`, card badges, styles; 11 component specs,
two card specs, one settings-page spec. Deviations it reported: fieldset
inside the project form with detached `form=` ids; in-row Remove confirm (as
BuildRow) rather than a dialog; `localDateTime` for last synced; Hidden saves
on toggle; `stale_row` shows the message and revalidates the list; card
names via `listPlatforms` under `<Loading>`; `listPlatforms`/`listListings`
mocks added to ProjectSettings.spec. It noted `syncedSummary` trusts the
validated snapshot's shape. `eslint:lint` doesn't exist for this project;
`lint` is its ESLint run.

Review: read the full diff (types, calls, helpers, fieldset, row, card,
page). Ran test, typecheck, lint and build myself: typecheck, lint (one new
`solid(reactivity)` warning on `ListingRow` `save`, as `BuildRow` has) and
build pass. Tests failed intermittently in `src/api/login/passkey.spec.ts`
and `enroll.spec.ts`. That predates this step: on a clean HEAD worktree
the full suite passed 6/6, but the login specs fail when
`ProjectSettings.spec.tsx`, `projects.spec.ts` or `builds.spec.tsx` run
before them in one worker (`isolate: false` in vite.config.ts). The new
spec files only make that order more likely. Not fixed here; reported to
the user. Accepted the deviations; no code changes.

## Step 6: Site controls (2026-12-13)

Model: sonnet (plan-step-executor).

Goal: `@sedaia/ui/svelte` exports install controls for a catalog
`ProductListing`, one component per platform chosen by a map, and the
business site's CSP allows the registry's embed origins; nothing renders
them yet.

Decided with the user before delegating: unavailable listings shown with
their status (confirmed); embed origins in `script-src` and `frame-src` for
every route, dev and production; the named-channel box as URL + Copy + a
version link, with the steps in a collapsed details section.

Agent report: done as briefed. Dispatcher, JetBrains and Blender components,
`CopyField`, `embed-script.ts`, fixtures, 18 browser specs, deps via
`pnpm add --filter`, CSP and `ssr.noExternal`. Deviations: the script URL is
`/assets/scripts/mp-widget.js` (the brief's `/static/js/` was 403, the docs
page 404; it checked the live script's API); the vite config imports the
registry by relative path (Node can't load the lib's `.js` specifiers); the
origins are cast to SvelteKit's `https://` type. It ran `git stash` and
`stash pop` once during a typecheck comparison (tree intact, stash list
empty). Reported `@sedaia/lib:test` failing on an empty `duration.test.ts`.

Review: read the full diff and every new file. Ran ui test, typecheck and
eslint:lint, business-svelte typecheck, eslint:lint and build: pass.
business-svelte test fails one spec, `products.spec.ts` "rejects when the API
responds with an error" (`res.json is not a function`): it predates this
step (`@sedaia/api`'s `http.ts` calls `res.json()` on an error, the mock has
no `json`); not fixed here. The empty `packages/lib/src/lib/duration.test.ts`
also predates it. Changed: the widget effect now clears its element before
`setupMarketplaceWidget`, so a new plugin id replaces the frame rather than
adding a second.

## Step 7: Seed (2026-12-13)

Model: haiku (plan-step-executor).

Goal: `017` seeds two unsynced `release_listings` rows: Blender Development
on JetBrains Marketplace (`33424`, channels `{ "beta": "dev" }`) and Sakura
Character Rig on Blender Extensions (`Sakura_Rig_GUI`); the cron syncs them.

Nothing was open before delegating.

Agent report: done as briefed. There's one INSERT with a `VALUES` list joined
to `release_projects`. It checked the identities and schemas by reading the
code. It ran every migration on a throwaway Homebrew PostgreSQL 18 (port
55432, scratchpad). The runner's checks all passed, and both rows were
present with null sync columns. The DB specs passed (26) and
`database:test` passed. One of its own follow-up queries used a slug column
that the view doesn't have; this didn't affect the result.

Review: read the diff. Then ran `parseListingFields` and `listingIdentity`
on both field sets with tsx: both parse, and the identities match. Restarted
the throwaway database: `release_catalog` shows 0 listings for both projects
and both rows have no state. The DB specs ran again and 26 passed;
`database:test` passed. Stopped the server. No changes.
