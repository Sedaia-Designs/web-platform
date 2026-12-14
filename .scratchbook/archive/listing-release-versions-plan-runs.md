# Per-Release Listing Versions Plan: run log

## Step 1: Schema (2026-12-13)

**Model:** sonnet (plan-step-executor).

**Goal:** `017` gains `per_release_versions`, `release_listing_versions`, the
Sakura_Rig_GUI seed switch and each catalog release's `listingVersions`; the
runner's checks cover it; rehearsed on a throwaway PostgreSQL 18.

**Before delegating:** the user confirmed Neon has `001`–`015` only, so `017`
is still unapplied there. The user gave the Rig UI mapping (3.1.0 for
R7.2.0–R7.4.1, "V4" for C7.5 and newer), recorded for step 4. The
`@sedaia/types` change moved to step 2, because `ProductReleaseSchema`
`satisfies ProductRelease`.

**Agent report (summary as given):** it made the schema, trigger, view, seed
switch and grant changes exactly as §3. It added three runner checks
(`listingVersions` arrays, entry fields, a count against the public rows) and
put `listingVersions` in 'release fields'. It rehearsed on a container on
port 5433: every migration from empty, `verify-catalog`, the dev releases
seed and its check. By hand, the view entry appeared, the cross-project FK
refused the row in both directions, blank, spaced and 65-character versions
were refused, a switch-off kept the rows, the trigger fired on
`per_release_versions` but not on `snapshot`/`synced_at`, both cascades
worked, and the grants were in place. The api-worker DB specs passed (26)
with `vitest run db.test` against the throwaway DB. `api-worker:test`
passed, and `api-worker:typecheck` passed with `--skipSync`. Nx reports the
workspace's TypeScript references out of sync, and it didn't run `nx sync`.
No deviations, no questions.

**Review:** read the whole diff; it matches §3 and §6. Rechecked on my own
container (port 5434): migrations from empty, `verify-catalog` passed with
23 true checks and no failures, the releases seed, a 7.4.1 → 3.1.0 row
shown in the view with the listings set live, the count check still true,
the cross-project insert refused by the composite FK, and the DB specs
passing (26). `database:test` passed, and `api-worker` test and typecheck
passed (`--skipSync`). Nothing changed.

## Step 2: API (2026-12-13)

**Model:** sonnet (plan-step-executor).

**Before delegating:** non-semver versions through a per-listing
`version_scheme` (`semver` default | `free`) in `017` (user chose the
recommended option).

**Goal:** the admin API can switch a listing to per-release versions and set its
version scheme, release reads/writes carry `listingVersions`, and the public
`/v2` product catalog parses and serves each release's `listingVersions` with
name and pageUrl, all tested.

**Agent report (summary):** implemented all of the scope. `api-worker:test`
1014 passed / 28 skipped; typecheck (`--skipSync`) and lint passed for
api-worker and @sedaia/types; `database:test` 7 passed; throwaway
`postgres:18` on 55432: every migration, `verify-catalog`, DB specs 28 passed;
the container was removed. Deviations it raised: replace keeps switched-off
rows (otherwise every editor save would delete them); blank entries for
switched-off listings refused; `PATCH` locks release then project; new release
queries in `releases/sql.ts` because `releases.test.ts` mocks
`listings/sql.ts`.

**Review:** read the full diff. Accepted the replace semantics (they follow §2's
"turning it off keeps the rows"). Checked the lock order: nothing locks a
project and then writes release rows (project edits touch only projects and
branches), so release → project can't cycle. Reran the checks:
api-worker and @sedaia/types test/lint/typecheck pass. `nx affected` shows two
failures that predate this step and are unrelated: an empty
`packages/lib/src/lib/duration.test.ts` ("No test suite found") and
business-svelte's `/v1` `products.spec.ts` (its fetch mock has no `json`).
No changes made in review.

## Step 3: Panel (2026-12-13)

**Model:** sonnet (plan-step-executor).

**Goal:** the panel has the listing switch and scheme picker, the editor's
per-listing version inputs saved with the release, and the list badge
following §2's matching rule, with Vitest specs.

**Before delegating:** nothing open; the scheme picker as a select beside the
switch, shown while it's on, taken as the convention.

**Agent report (summary as given):** types, `patchListing`, `ListingRow`
checkbox and scheme select, editor inputs with prefill, unsaved comparison and
save body, `marketplaceVersions` with Blender, `ReleaseList` loading listings
for any project with one, fixtures and specs. Deviations: `listingVersions`
goes in a PATCH only when a switched-on version changed (then all of them);
`releaseErrorMessage` unchanged; no per-field reset button for the new inputs.
Tests 454 pass, typecheck (`--skipSync`) and eslint pass. No questions.

**Review:** read the full diff; the matching rule, the switched-on-only save
and the prefill match the plan. Reran test (58 files, 454 passed), typecheck
and eslint:lint for `@sedaia/sedaia-admin`: all pass. Nothing changed.

## Step 4: Backfill (2026-12-13)

**Model:** haiku (plan-step-executor).

**Goal:** `releases_seed.sql` records each SACR release's Rig UI version in
`release_listing_versions`, safe to rerun, and `releases_seed_check.sql` lists
differences from that mapping.

**Before delegating:** nothing open; the mapping is in the decisions table.

**Agent report (summary as given):** INSERT before `COMMIT` with integer-array
version comparison, joined on the switched-on `Sakura_Rig_GUI` listing, `ON
CONFLICT DO NOTHING`; header bullet; check query before "Latest per branch".
Rehearsed on a throwaway PostgreSQL 18 (`migrate.mjs apply`): seed twice, 6
rows (release 7.2.0, 7.2.1, 7.3.0, 7.4.0, 7.4.1 → 3.1.0; beta 7.5.0 →
4.0.0-alpha.1), the new check empty, a hand-set alpha 2 kept on rerun and
shown by the check, a deleted row reported. Container removed. No questions.

**Review:** read the diff; it follows the decisions. Reworded the check's
comment on hand-set versions. The dev DB reset follows the commit.
