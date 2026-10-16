# Content database

## Directory layout

`baseline.sql` creates the accepted empty-database schema and catalog data.
`historical-migrations.json` retains the original identities and SHA-256
checksums for `001`–`015`, plus executable SQL for the older upgrade path.
`015_retire_unused_project_tables.sql` remains a separate executable migration
because production application is pending. Future migrations start at `016`.
The legacy-only `003` conversion is never replayed on a fresh database.

- [`render-catalog/`](render-catalog/) documents the render format
- [`plans/release-publishing.md`](plans/release-publishing.md) describes the
  separate artifact publishing project.

`migrate.mjs` records each historical identity, checksum, and application time
in `schema_migrations`. A fresh database applies the checked baseline in one
transaction and records `001`, `002`, and `004`–`015`; an existing database
validates its original ledger against the historical manifest. The runner
rejects changed checksums, missing history, and history in the wrong order.
Each future numbered file and its ledger entry run in one transaction, so a
failed file rolls back and can be retried. Keep future catalog changes in new
numbered files; never edit an applied migration or the checked baseline.

## Seed artifact retirement plan

The database contents are the accepted state. This plan changes repository
artifacts and the fresh-install process, not existing catalog rows. Remove each
artifact only after its own retirement condition is met.

| Files                                                                       | Current role                                                           | Retirement condition                                                                                                                                                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sacr_catalog.csv`                                                          | Source used to generate immutable `005`                                | Retired on 2026-10-15 after confirming no active generator or import consumer. The tracked source remains recoverable from Git history.                                                                    |
| `render-catalog/images/creations/2026/sherese-camping-with-friends/`        | Source image, generated variants, and metadata for the `009` proof row | Retain for now. The three documented CDN object URLs returned HTTP 404 on 2026-10-15. Confirm publication and an independent retained copy of the original image and metadata before removing local files. |
| `001`–`014` individual SQL, including seed files `005`, `007`, `009`, `010` | Former fresh replay and existing upgrade source                        | Retired after building and testing `baseline.sql` and `historical-migrations.json`. The manifest retains the original checksums and executable SQL for `003`–`014`.                                        |
| `test-run/`                                                                 | Rehearsal evidence and the legacy conversion fixture                   | Retain through the production baseline decision. Consolidate or archive only after the release record contains the required evidence.                                                                      |

The compact baseline was generated from a disposable PostgreSQL 16 fresh
rehearsal, not from production data. A restore into a second disposable
database produced an identical normalized schema and catalog dump. The
standalone import scripts now require tables created by migrations instead of
loading `001` or `002` themselves. The historical manifest preserves the
legacy `003` conversion and subsequent upgrades. The synthetic legacy fixture
still stops safely at `015` when its old Blender table contains rows; that
table needs operator review before retirement. Production baseline or
migration application remains a separate approved operation.

## Release procedure

Set `DATABASE_URL` for a **disposable database** (or an isolated production-like
branch) before running these commands. Never point a rehearsal at production.
The runner does not run during API or site deployment.
Automated pull-request validation on disposable Neon branches remains future
work; a CI job should create an isolated branch, run the same checks, and
remove that branch when the pull request closes.

### Fresh database

The database must have no content tables and no migration ledger. The command
applies `baseline.sql` and records `001`, `002`, then `004` through `015`.
Migration `003` is excluded because its source table exists only in old
databases:

```sh
DATABASE_URL=... node database/migrate.mjs apply --path fresh --approved apply
NX_ISOLATE_PLUGINS=false npx nx run database:validate-migrations -- --path fresh
```

### Existing database

First run **read-only** inventory against a copy or production-like branch:
list current tables and views, `schema_migrations` if present, and row counts
for `project_addon_artifacts`, both split artifact tables, SACR, Blender
Development, and renders. Compare those objects and the applied history to
the manifest and baseline before choosing a baseline. Historically, `008` drops and
recreates `project_renders`; back up any render rows before crossing it.
The production read-only check, when authorized, is:

```sql
SELECT relname, relkind FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname IN ('schema_migrations', 'project_addon_artifacts',
                  'project_blender_development_artifacts',
                  'project_sakura_rig_interface_artifacts', 'project_renders',
                  'sacr_releases', 'sacr_artifacts',
                  'blender_development_artifacts', 'sacr_download_catalog',
                  'blender_development_download_catalog', 'render_catalog')
ORDER BY relname;
-- Only if schema_migrations exists:
SELECT migration_name, checksum, applied_at FROM schema_migrations
ORDER BY applied_at, migration_name;
-- Count each existing table above separately; query each existing view's data.
```

If the old shared `project_addon_artifacts` table exists, use the
`existing-legacy` path. After confirming `001` and `002` are already present,
baseline **only** through `002`; the runner then executes and verifies `003`
transactionally. Never mark `003` applied without confirming the conversion.
Migration `015` refuses to drop a nonempty legacy Blender project table. A
legacy database with converted rows will stop there until an operator has
reviewed and archived or reconciled those rows; do not bypass the guard or
claim that the entire legacy path has completed.

```sh
DATABASE_URL=... node database/migrate.mjs baseline --path existing-legacy --through 2 --reviewed 2
DATABASE_URL=... node database/migrate.mjs apply --path existing-legacy --approved apply
NX_ISOLATE_PLUGINS=false npx nx run database:validate-migrations -- --path existing-legacy
```

If the database already has the current catalog tables and no shared table,
use `existing-current`. Review the exact last applied migration and baseline
through that number (at least `004`). This path permanently excludes `003`.
The three retired tables from `002` may be absent: they are intentionally not
part of the current schema. On the 2026-10-15 isolated Neon branch, they were
absent, while the public catalog views and data matched `014`. The reviewed
baseline stopped at `014`; `015` was then applied as a separate forward
migration. Do not recreate the retired tables to make the baseline look like
an old schema. For a database with the same reviewed state:

```sh
DATABASE_URL=... node database/migrate.mjs baseline --path existing-current --through 14 --reviewed 14
DATABASE_URL=... node database/migrate.mjs check --path existing-current
DATABASE_URL=... node database/migrate.mjs apply --path existing-current --approved apply
NX_ISOLATE_PLUGINS=false npx nx run database:validate-migrations -- --path existing-current
```

Do not guess the baseline from a table's existence alone. If production state
is unknown, the production baseline and application remain pending. A reviewed
baseline records history without replaying SQL.

### Pre-production and production gate

For each release, create a disposable empty database and run the fresh path.
The 2026-10-15 fresh-path rehearsal on local PostgreSQL 16.15 passed; see
[`test-run/rehearsal.md`](test-run/rehearsal.md). That result does not replace
a new rehearsal for a later migration release.
The same day, a synthetic `existing-legacy` fixture passed; see
[`test-run/legacy-fixture-rehearsal.md`](test-run/legacy-fixture-rehearsal.md).
It is not a substitute for a production-like copy.
The 2026-10-15 existing-current rehearsal on an isolated Neon child branch
passed; see [`test-run/production-like-rehearsal.md`](test-run/production-like-rehearsal.md).
On 2026-10-16 UTC, the user approved the production `main` baseline through
`014` and `015` application. A fresh restore-tested backup with a verified
Proton copy preceded the write. The final production ledger has 14 entries,
excludes `003`, and has no pending migrations; catalog checks and view digests
matched the pre-release inventory. See the
[`production release record`](test-run/production-release-decision.md).
For later releases, rehearse the existing path again on an isolated copy or
branch of the current schema and data. `validate-migrations` checks both API catalog views and the
render view, the expected 38 SACR releases, 89 SACR artifacts, 12 Blender
artifacts, 58 renders, JSON shape, and duplicate CDN paths. Investigate any
count difference instead of changing the expected value to make a check pass.
Run `check` twice to confirm no pending files after application. Keep the
rehearsal database separate from production and destroy it after review.

For production, obtain a backup and a deliberate release approval **after**
reviewing the read-only inventory, exact baseline, pending IDs and checksums,
and the relevant rehearsal results. An operator then runs `check` and, if approved,
`apply --approved apply` manually with the correct path and production
connection. Run `validate-migrations` afterward and capture the ledger and
catalog counts in the release record. Apply required schema changes before
deploying API code that depends on them. Deployment workflows do not call the
runner. If the read-only production inventory has not been performed, stop
before baselining or applying anything.

### Free-plan backup procedure

The production `main` PostgreSQL 18 dump and isolated restore test are recorded
in [`test-run/production-backup-verification.md`](test-run/production-backup-verification.md).
The Mac user LaunchAgent `com.sedaia.database-backup` checks hourly and, when
the latest backup is at least 24 hours old, uses the unpooled production
connection to write a custom-format archive to the FileVault-protected
`~/Documents/SedaiaBackups/` folder and copy it to the active Proton Drive
`SedaiaBackups/` folder. It keeps the five newest Mac archives, including
named pre-migration archives. An older Mac archive is removed only after its
Proton copy has the same SHA-256 and File Provider reports it uploaded; Proton
copies are retained. Check
`~/Documents/SedaiaBackups/backup.log` and `backup-error.log`, then verify the
new Proton copy reports uploaded before relying on it. The job depends on the
Mac being available, Docker running, the project SSD being mounted, and
Proton Drive syncing. If an older Proton copy cannot be verified, the job
keeps the Mac file and logs an error, so the local count can temporarily exceed
five. It has no external failure alert.

Immediately before an approved production migration, run
`/opt/homebrew/bin/node ~/Documents/SedaiaBackups/backup-to-proton.mjs --force`
to create a fresh archive even if the scheduled copy is recent. Verify its
SHA-256, restore it
to an isolated database, check catalog counts and views, and confirm its Proton
Drive upload. Do not use an older scheduled archive as the release recovery
point merely because the job is installed. Production restore or branch swap
requires its own reviewed recovery decision.

## Sakura Character Rig catalog

The current SACR download catalog is defined by `004_sacr_catalog.sql` and
populated by `005_sacr_catalog_seed.sql`, generated from the retired
`sacr_catalog.csv` source retained in Git history.
The archived upgrade applies those migrations in order; the fresh baseline
contains their final result. The seed upserts 38
releases and 89 artifacts, including their active Cloudflare R2 `cdn_path`,
byte size, and SHA-256 digest. The `sacr_download_catalog` view returns the
branch/version/build JSON payload. Its `path` values begin with `blender/`;
the API prepends the CDN origin and `/downloads/` when returning download URLs.
`011_sacr_catalog_build_key.sql` adds each
artifact's `buildKey` to that view. The business download component uses this
key with the API's redirect route; the display label is not always the key.
`012_sacr_build_order.sql` displays Pack first, Standard (including
legacy `default`) second, Lite third, and other builds in their existing order.

The older `project_sacr_artifacts` table is absent from the current database.
Migration `015` drops it only if it is empty; a nonempty table stops the
migration for operator review. The public API uses `sacr_download_catalog`.

## Blender Development catalog

The archived upgrade applies `006_blender_development_catalog.sql`, then
`007_blender_development_catalog_seed.sql`. The fresh baseline includes the
resulting 12 published
Blender Development archives: one beta and eleven canary versions. The disabled
stable placeholder is excluded. The public ZIPs were downloaded to verify their
exact byte sizes and SHA-256 digests; those values are stored in
`blender_development_artifacts` alongside the CDN paths. Release dates, notes,
licenses, and display size labels came from the existing project catalog rows.

`blender_development_download_catalog` returns the public branch/major/artifact
JSON payload. Its paths begin with `jetbrains/`, matching SACR's program-prefixed
format. `013_project_catalog_cdn_paths.sql` converts existing catalogs
to this format. Each version has one artifact, so there is no separate build table.
The Ktor API reads this view. The retired
`project_blender_development_artifacts` table is absent from the current
database and is dropped by `015` only if empty.

`content_documents` stores legacy JSON and Markdown files under their paths relative
to `sedaia-portfolio-legacy/src/data`, except for the four project catalog files.
`002_project_catalog.sql` historically created these project import tables:

| Legacy file                               | Table                                    | Row                       |
| ----------------------------------------- | ---------------------------------------- | ------------------------- |
| `addon-index.json` (`BlenderDevelopment`) | `project_blender_development_artifacts`  | Retired by `015` if empty |
| `addon-index.json` (`SakuraRigUtilities`) | `project_sakura_rig_interface_artifacts` | One downloadable build    |
| `code.json`                               | `project_code_cards`                     | Retired by `015` if empty |
| `renders.json`                            | Retired legacy source                    | Not imported              |
| `sacr-index.json`                         | `project_sacr_artifacts`                 | Retired by `015` if empty |

The remaining rig interface artifact table retains source metadata as JSONB
alongside typed keys and paths.
`source_artifact_path` records the old branch path plus filename. Set
`published_artifact_path` to the new path in the Sedaia CDN bucket; the import
never overwrites it. A null published path means that the new location has
not been assigned yet.

The current `project_renders` table is defined by `008_render_catalog.sql`.
The archived upgrade applies that file, then `009_render_catalog_proof.sql` for the proof record from
`render-catalog/images/creations/2026/sherese-camping-with-friends/metadata.csv`,
and `010_render_catalog_seed.sql` for the 57 converted legacy renders from
`/Volumes/SandiskEPSSD/Scripts/combined-render-metadata.csv`.
The schema replacement removes the old render rows; their metadata has already
been converted to the CSV format described in `render-catalog/README.md`.
The legacy project importer no longer writes to `project_renders`.

Existing databases with the former shared `project_addon_artifacts` table use
`003_split_plugin_artifacts.sql` once through the `existing-legacy` path. The
runner executes it transactionally. The migration preserves every row and drops the
shared table only after its row count matches the two new tables.

The generic content import command requires the migrated `content_documents`
table and upserts changed documents without
removing records that are absent from the source directory:

```sh
node --env-file=.env/neondb apps/business/scripts/import-legacy-data.mjs \
  /Volumes/SandiskEPSSD/CodeProjects/sedaia-portfolio-legacy/src/data
```

Run this command whenever records change; it does not require a site deployment.
Keep `DATABASE_URL` out of Git and browser code. Projects such as SACR should read
published manifests through a read-only HTTPS API rather than connecting to Postgres
from a distributed client.

The project catalog importer is a legacy utility. It refuses to run against a
database with the current SACR or Blender catalog views, because running it
would recreate retired project tables. It can still validate source files
without a database connection:

```sh
npx nx run @sedaia/business:import:project-catalog -- \
  /Volumes/SandiskEPSSD/CodeProjects/sedaia-portfolio-legacy/src/data/json/projects --dry-run
```

The retired import used to create legacy tables and upsert source fields other
than renders. The four migrated JSON
documents were removed from `content_documents` after their new rows were verified;
the generic importer skips them on future runs.

The legacy JSON still contains old download paths such as
`assets/blender/SACR/Stable`. Public SACR and Blender Development routes read
their normalized catalog tables and views instead of those paths.

`api.sedaia-designs.org` is the intended public API host. Do not use a Vercel
Function on the business site as the published manifest endpoint. The Ktor
service queries this database at runtime, so changing records does not require
a site deployment. Its project routes are documented in `apps/api/README.md`.
