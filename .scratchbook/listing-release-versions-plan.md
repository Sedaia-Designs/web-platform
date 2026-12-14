# Per-Release Listing Versions Plan

This plan lets a release record which version of a marketplace listing it
ships, for listings whose versions don't follow the project's own. The case
is Sakura Character Rig: its Blender Extensions listing (`Sakura_Rig_GUI`,
Sakura's Rig Interfaces, 3.1.0 today) is the Rig UI add-on that the SACR
builds bundle. The Rig UI was started around SACR R7.1–R7.2 and is numbered
on its own.

It extends the finished
[marketplace listings plan](archive/marketplace-listings-plan.md), whose
schema, registry and sync it builds on.

Written 2026-12-13; last checked against the code 2026-12-13 (after
step 3, the panel).

## Contents

1. [Goals](#goals)
2. [Design](#design)
3. [Schema](#schema)
4. [API](#api)
5. [Admin panel](#panel)
6. [Public catalog](#catalog)
7. [Build order](#order)
8. [Decisions made](#decisions)
9. [Open questions](#open)

<a id="goals"></a>

## 1. Goals

- A SACR release records its Rig UI version, which is entered in the release
  editor.
- The admin release list's marketplace badge (`marketplaceVersions` in
  `apps/sedaia-admin/src/lib/releases/marketplaces.ts`) matches a listing on
  that version rather than the project's, so a SACR release that ships the
  Rig UI version Blender Extensions has gets a Blender Extensions badge.
- The public catalog carries each release's listing versions, so the product
  page can show "Includes Sakura's Rig Interfaces 3.1.0" once the business
  site moves to `/v2`. The live site doesn't change now (sites stay on `/v1`).
- Existing SACR releases get their Rig UI versions from a mapping in the dev
  releases seed.

<a id="design"></a>

## 2. Design

**Per listing, per release** (decided 2026-12-13). A listing gains an admin
switch, **versions set on each release** (`per_release_versions`). For such
a listing, each release may record one version, and that version is the
listing's version for the release. Listings without the switch keep using
the release's own version.

The versions belong to the listing: removing the listing removes them
(`ON DELETE CASCADE`). Turning the switch off keeps the rows but ignores
them, so turning it back on restores them.

**Matching rule**, for the admin badge and later the site. A release's
version for a listing is its recorded version when the listing has the
switch. Without the switch, it's the release's own version. A release with
the switch on but no recorded version has none and matches nothing. Then:

- JetBrains Marketplace: an update in the snapshot with that version and the
  release's branch (`branchKey`), as now.
- Blender Extensions: an archive in the snapshot with that version. The
  Blender API lists only the current version, so only the releases that ship
  it get the badge; older Rig UI versions aren't known to the platform's API.

So a Blender listing without the switch matches on the release's own version.
That fits a future project whose extension _is_ the project. Today's rule,
which leaves Blender listings out, goes away.

<a id="schema"></a>

## 3. Schema

Folded into `017_release_management.sql`, as the listings were. Neon has
`001`–`015` only (confirmed by the user 2026-12-13, before step 1), so `017`
is still unapplied there.

```sql
ALTER TABLE release_listings
    ADD per_release_versions BOOLEAN NOT NULL DEFAULT FALSE;  -- written inline in CREATE TABLE
-- releases needs UNIQUE (id, project_id), and release_listings UNIQUE (id, project_id),
-- for the composite keys below.

CREATE TABLE release_listing_versions (
    release_id UUID NOT NULL,
    listing_id UUID NOT NULL,
    project_id UUID NOT NULL,
    version TEXT NOT NULL CHECK (version ~ '^\S+$' AND length(version) <= 64),
    PRIMARY KEY (release_id, listing_id),
    -- Both must belong to the same project.
    FOREIGN KEY (release_id, project_id) REFERENCES releases (id, project_id) ON DELETE CASCADE,
    FOREIGN KEY (listing_id, project_id) REFERENCES release_listings (id, project_id) ON DELETE CASCADE
);
```

- `per_release_versions` is an admin column, so it joins `fields`, `hidden`
  and `display_order` in the `release_listings_updated_at` trigger's
  `UPDATE OF` list.
- The version is free text without spaces in the database, not
  semver-checked: platforms number versions their own way. The API checks it
  against the listing's `version_scheme` (decided 2026-12-13, §8):
  `release_listings` gains `version_scheme TEXT NOT NULL DEFAULT 'semver'
  CHECK (version_scheme IN ('semver', 'free'))`, an admin column in the
  trigger's `UPDATE OF` list beside `per_release_versions`. Added in step 2.
- Writing a release's versions bumps the release's `updated_at` (the API
  updates the release row in the same transaction), so editors see each
  other's changes.
- `sedaia_admin_api` gets `SELECT, INSERT, UPDATE, DELETE` on the new table.
- The `017` listing seed sets `per_release_versions` for `Sakura_Rig_GUI`.

<a id="api"></a>

## 4. API

- **Listings** (`listings/routes.ts`): `PATCH` accepts `perReleaseVersions`
  and `versionScheme` (`'semver' | 'free'`) beside `fields` and `hidden`;
  neither is a field edit, so they don't re-sync. `ReleaseListingResponse`
  gains both. Changing the scheme doesn't touch recorded versions; it applies
  to the next write.
- **Releases**: `ReleaseSummary` (and so `ReleaseResponse` and the list)
  gains `listingVersions: { listingId: string; version: string }[]`, holding
  every recorded row, including those of listings that have the switch off.
  Create and `PATCH` accept `listingVersions` and replace the release's rows
  with them (an empty or blank version removes that row). They refuse 400
  `invalid_request` a listing of another project, one without the switch, or
  a version that isn't full semver for a listing whose scheme is `semver`,
  under `lockProject` so a listing edit can't race them. Audited as part of
  `release.create` / `release.update`.
- Drafts and published releases alike can be edited. A version change on a
  published release purges `catalog-releases-<slug>`, as other release edits
  do.

<a id="panel"></a>

## 5. Admin panel

- **Listing row** (`ListingRow`): a "Versions set on each release" checkbox.
  Like Hidden, it saves when toggled. Beside it, while it's on, the version
  scheme (Semver / Free text), also saved on change.
- **Release editor** (`ReleaseDetailsFieldset`): one optional text input per
  listing with the switch, labelled "<snapshot name, else platform name>
  version", e.g. "Sakura's Rig Interfaces version". It's saved with the
  release. The editor loads `listListings(slug)` for the labels.
- **Release list**: `marketplaceVersions` follows the matching rule in §2,
  taking the release's `listingVersions`. The list loads listings for any
  project that has one, not only a JetBrains one.

<a id="catalog"></a>

## 6. Public catalog

Each release in `release_catalog` gains `listingVersions`: `{ platform,
identity, version }` for each recorded version whose listing has the switch,
isn't hidden and has a state (the listings the catalog already shows). The
API adds the listing's name from its snapshot (`name`), falling back to the
registry's platform name, and its `pageUrl`. `ProductCatalog`'s release type
in `@sedaia/types` and `ProductCatalogSchema` get the matching field, and
the runner's catalog checks cover it. The business site renders nothing new
until the `/v2` move.

<a id="order"></a>

## 7. Build order

Each step is tested before the next and committed on its own.

1. **Schema** in `017`, the seed switch, the catalog view's
   `listingVersions` and the runner checks. (The `@sedaia/types` change moved
   to step 2: `ProductReleaseSchema` `satisfies ProductRelease`, so the type
   and the catalog parse change together.)
   Rehearsed on a throwaway PostgreSQL 18 (every migration, the runner's
   checks, the api-worker DB specs).
   **Done 2026-12-13** in `database/017_release_management.sql`:
   `releases` and `release_listings` gain `UNIQUE (id, project_id)`;
   `release_listings.per_release_versions` (inline, in the trigger's
   `UPDATE OF` list); `release_listing_versions` exactly as §3, created after
   both tables; the grant; the seed sets the switch for `Sakura_Rig_GUI` only.
   Each release in `release_catalog` has `listingVersions`
   (`{platform, identity, version}`, `[]` when none, in the listings' display
   order, only for listings switched on, not hidden and with a state). Runner
   checks in `database/migrations.mjs`: `listingVersions` is in 'release
   fields', is an array, its entries have string `platform`, `identity` and
   `version`, and their count equals the public rows (switched-on, unhidden
   listing with a state; published, unhidden, undeleted release). Rehearsed on
   a throwaway PostgreSQL 18: every migration, `verify-catalog`, the dev
   releases seed, and by hand the FK, CHECK, cascade, trigger and switch-off
   behaviour, grants, and `api-worker`'s DB specs (26 passed, run as
   `TEST_DATABASE_URL=… vitest run db.test`, because `test-db` migrates the dev
   DB on 5432). Not yet on Neon; the dev DB is reset at the plan's end.
   For step 2:
    - The view has no `name` or `pageUrl`. Resolve each entry against the
      project's parsed listings by `platform` + `identity` (`listingIdentity`
      from `@sedaia/lib` on the stored `fields`; both snapshots carry
      `name`), and drop an entry whose listing didn't parse, as
      `productListing` drops the listing.
    - `api-worker:typecheck` needs `--skipSync`: Nx reports the TypeScript
      project references out of sync (not caused by this plan).
2. **API**: `version_scheme` in `017`, the listing switch and scheme, the
   release reads and writes, the catalog
   parse with `ProductRelease.listingVersions` in `@sedaia/types`, with
   route specs (SQL mocked) and DB specs for the new queries.
   **Done 2026-12-13.** `017`: `release_listings.version_scheme`
   (`semver` default | `free`), in the trigger's `UPDATE OF` list.
   Listings (`listings/routes.ts`, `listings/sql.ts`): `PATCH` takes
   `perReleaseVersions` and `versionScheme`, no re-sync, audited in `changed`;
   a switch change purges when the listing is shown, a scheme change never.
   Releases: `listingVersions` is in the shared summary JSON (`summaryFields`
   in `releases/sql.ts`, listing display order), so the list, the release
   and `lockRelease` carry it. Create and `PATCH` (`release.ts`) check them
   with `checkListingVersions` (`releases/listing-versions.ts`) under
   `lockProject`, write with `replaceListingVersions`, bump with
   `touchRelease`, audit `listingVersions` (`{old,new}` on update) and purge
   as other edits. Catalog: `ProductCatalogSchema` (`v2/products/schemas.ts`)
   now transforms the whole document, resolving entries by platform +
   `listingIdentity`; `ProductListingVersion` in `@sedaia/types`.
   Beyond the plan:
    - **Replace keeps switched-off rows**: a write replaces only the rows of
      listings with the switch on (the editor can't send the others, which
      are refused), so turning a switch off and on keeps the versions, as §2
      says. Switched-off rows aren't compared for "changed".
    - A blank version for a switched-off listing is still refused; duplicates
      too; at most 100 entries.
    - `PATCH` locks the release, then the project (the slug comes from the
      release); no path locks the project and then writes release rows.
   Tested: route specs (SQL mocked) in `releases.test.ts` and
   `listings/routes.test.ts`, catalog specs in `products.test.ts`, DB specs
   in `listings/sql.db.test.ts` and a `flow.db.test.ts` step, run on a
   throwaway PostgreSQL 18 with every migration and `verify-catalog`.
   For step 3:
    - The panel's own types in `apps/sedaia-admin` don't have
      `listingVersions`, `perReleaseVersions` or `versionScheme` yet.
    - Send `listingVersions` with every editor save only for switched-on
      listings; a blank input sends `''` (removes the row). Prefill from
      `release.listingVersions`, ignoring entries of switched-off listings.
    - The scheme picker shows while the switch is on; a `semver` listing's
      input can hint the format, and the API's 400 message names the entry
      as `listingVersions.<i>.version`.
3. **Panel**: the listing checkbox, the editor inputs and the list badge's
   matching rule, with Vitest specs.
   **Done 2026-12-13** in `apps/sedaia-admin`. Types (`types/releases.ts`):
   `perReleaseVersions`, `versionScheme` (`ListingVersionScheme`) on listings,
   `listingVersions` on `ReleaseSummary`, `ReleaseListingEdit` for
   `patchListing`, optional `listingVersions` on `ReleaseCreate`/`ReleaseEdit`.
   `ListingRow`: a "Versions set on each release" checkbox saving on toggle,
   and a Semver / Free text select shown while it's on, saving on change.
   Editor: `ReleaseEditor.tsx` loads `listListings(slug)` when the project has
   any listing; `ReleaseDetailsFieldset` has one input per switched-on listing
   labelled by `listingVersionLabel` (semver ones show a `4.0.0-alpha.1`
   placeholder); helpers `savedListingVersions`, `sameListingVersions` and
   `listingVersionEntries` in `lib/releases/editor/form.ts`; the save takes
   the listings. `marketplaceVersions` follows §2, Blender matched by
   `archives[].version` with the snapshot's `pageUrl`; `ReleaseList` loads
   listings for any project with one. Tested with Vitest (form, save,
   marketplaces, fieldsets, listings, ReleaseList specs; 454 pass).
   Beyond the plan:
    - A `PATCH` carries `listingVersions` only when a switched-on listing's
      version differs from the saved one, and then every switched-on entry
      (the API replaces them together); a create omits it when none is on.
      Always sending it would leave every release "unsaved".
    - The API's `listingVersions.<i>.version` message shows as is; the new
      inputs have no per-field reset button (`ResetButton` takes a string
      `Editable`).
4. **Backfill**: the SACR release → Rig UI version mapping in
   `database/dev/releases_seed.sql`, safe to rerun as the rest of it is, plus
   a check in `releases_seed_check.sql`. As the last step, it finishes with
   the dev database reset (run-plan's final-step rule).
   **Done 2026-12-13** in `database/dev/releases_seed.sql`: an
   `INSERT INTO release_listing_versions` before `COMMIT`, for the
   `sakura-character-rig` listing `blender-extensions`/`Sakura_Rig_GUI` with
   the switch on. Versions compare as integer arrays of the core
   (`string_to_array(split_part(version, '-', 1), '.')::INT[]`), so 7.10 > 7.5
   and 7.5 prereleases count as 7.5+. `3.1.0` for the `release` branch 7.2.0
   to 7.4.1, `4.0.0-alpha.1` for 7.5+ on any branch; others get no row (canary
   7.2.0 included). `ON CONFLICT DO NOTHING` keeps hand-set versions. The
   check ("Sakura_Rig_GUI versions" in `releases_seed_check.sql`) diffs the
   same mapping both ways; a release later set by hand to alpha 2 or 3 shows
   there as expected. Rehearsed on a throwaway PostgreSQL 18: every migration,
   the seed twice (6 rows: R7.2.0–R7.4.1, B7.5.0), the check empty, a
   hand-set alpha 2 surviving a rerun. Then the dev DB was reset.

<a id="decisions"></a>

## 8. Decisions made

| Question    | Decision (2026-12-13)                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Data model  | Per listing, per release: a listing switch and a version per release and listing. Not project components, nor a SACR-only column. |
| Public site | The catalog carries each release's listing versions for the site's `/v2` move; the live site doesn't change now.                  |
| Backfill    | A mapping in `database/dev/releases_seed.sql`, applied to production with the rest of that seed.                                  |
| Migration   | Still folded into `017`: Neon has `001`–`015` only (user, before step 1).                                                         |
| Rig UI map  | `3.1.0`: R7.2.0 through R7.4.1. `4.0.0-alpha.1`: every 7.5+ release on every branch (C7.5 first) for now; alphas 2 and 3 are set by hand later. |
| Version form | Full semver, lowercase prerelease with a dot (`4.0.0-alpha.1` for "V4.0.0-Alpha 1"). Semver by default, but leave room for listings that number versions otherwise: the DB stays free text. |
| Non-semver versions | A per-listing `version_scheme` (`semver` default, or `free`) in `017`; the API refuses a non-semver version for a `semver` listing (user, before step 2). |

<a id="open"></a>

## 9. Open questions

None.
