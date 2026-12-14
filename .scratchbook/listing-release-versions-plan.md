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
`81f3aa4`, the admin list's marketplace badges).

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
- The version is free text without spaces, not semver-checked: platforms
  number versions their own way.
- Writing a release's versions bumps the release's `updated_at` (the API
  updates the release row in the same transaction), so editors see each
  other's changes.
- `sedaia_admin_api` gets `SELECT, INSERT, UPDATE, DELETE` on the new table.
- The `017` listing seed sets `per_release_versions` for `Sakura_Rig_GUI`.

<a id="api"></a>

## 4. API

- **Listings** (`listings/routes.ts`): `PATCH` accepts `perReleaseVersions`
  beside `fields` and `hidden`; it isn't a field edit, so it doesn't re-sync.
  `ReleaseListingResponse` gains `perReleaseVersions`.
- **Releases**: `ReleaseSummary` (and so `ReleaseResponse` and the list)
  gains `listingVersions: { listingId: string; version: string }[]`, holding
  every recorded row, including those of listings that have the switch off.
  Create and `PATCH` accept `listingVersions` and replace the release's rows
  with them (an empty or blank version removes that row). They refuse 400
  `invalid_request` a listing of another project, or one without the switch,
  under `lockProject` so a listing edit can't race them. Audited as part of
  `release.create` / `release.update`.
- Drafts and published releases alike can be edited. A version change on a
  published release purges `catalog-releases-<slug>`, as other release edits
  do.

<a id="panel"></a>

## 5. Admin panel

- **Listing row** (`ListingRow`): a "Versions set on each release" checkbox.
  Like Hidden, it saves when toggled.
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
2. **API**: the listing switch, the release reads and writes, the catalog
   parse with `ProductRelease.listingVersions` in `@sedaia/types`, with
   route specs (SQL mocked) and DB specs for the new queries.
3. **Panel**: the listing checkbox, the editor inputs and the list badge's
   matching rule, with Vitest specs.
4. **Backfill**: the SACR release → Rig UI version mapping in
   `database/dev/releases_seed.sql`, safe to rerun as the rest of it is, plus
   a check in `releases_seed_check.sql`. As the last step, it finishes with
   the dev database reset (run-plan's final-step rule).

<a id="decisions"></a>

## 8. Decisions made

| Question    | Decision (2026-12-13)                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Data model  | Per listing, per release: a listing switch and a version per release and listing. Not project components, nor a SACR-only column. |
| Public site | The catalog carries each release's listing versions for the site's `/v2` move; the live site doesn't change now.                  |
| Backfill    | A mapping in `database/dev/releases_seed.sql`, applied to production with the rest of that seed.                                  |
| Migration   | Still folded into `017`: Neon has `001`–`015` only (user, before step 1).                                                         |
| Rig UI map  | Rig UI 3.1.0: R7.2.0 through R7.4.1. Rig UI 4: C7.5 and newer. Its exact string is open (§9). |

<a id="open"></a>

## 9. Open questions

- **The Rig UI 4 version string** (step 4): the user gave the mapping as
  "V4" for C7.5 and newer; confirm the exact string (`4.0.0`, `4`, …) and
  whether "newer" includes later beta/release 7.5+ builds. Releases before
  R7.2.0 get no row.
