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
