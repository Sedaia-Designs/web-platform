# Content database

## Directory layout

Numbered SQL files stay at the top level because the import scripts load
`001_content_documents.sql` and `002_project_catalog.sql` by path. The catalog
schema and seed pairs are `004`/`005` for SACR, `006`/`007` for Blender
Development, and `008`–`010` for renders. `003` is a one-time conversion for
existing databases, not a fresh-install migration.

- [`sacr_catalog.csv`](sacr_catalog.csv) is the source for the SACR seed.
- [`render-catalog/`](render-catalog/) documents the render format
- [`plans/`](plans/) contains the proposed migration validation and release
  publishing workflows. These plans are not implemented migrations.

Apply numbered files deliberately according to the sections below; there is
currently no migration runner or schema version ledger.

## Sakura Character Rig catalog

The current SACR download catalog is defined by `004_sacr_catalog.sql` and
populated by `005_sacr_catalog_seed.sql`, generated from `sacr_catalog.csv`.
Apply the two SQL files in order to the content database. The seed upserts 38
releases and 89 artifacts, including their active Cloudflare R2 `cdn_path`,
byte size, and SHA-256 digest. The `sacr_download_catalog` view returns the
branch/version/build JSON payload. Its `path` values begin with `blender/`;
the API prepends the CDN origin and `/downloads/` when returning download URLs.
For an existing database, apply `011_sacr_catalog_build_key.sql` to add each
artifact's `buildKey` to that view. The business download component uses this
key with the API's redirect route; the display label is not always the key.
Then apply `012_sacr_build_order.sql` to display Pack first, Standard (including
legacy `default`) second, Lite third, and other builds in their existing order.

The older `project_sacr_artifacts` table contains legacy JSON import data and
is no longer populated by the project catalog importer. It can be retired once
consumers have moved to `sacr_download_catalog`.

## Blender Development catalog

Apply `006_blender_development_catalog.sql`, then
`007_blender_development_catalog_seed.sql`. The seed contains the 12 published
Blender Development archives: one beta and eleven canary versions. The disabled
stable placeholder is excluded. The public ZIPs were downloaded to verify their
exact byte sizes and SHA-256 digests; those values are stored in
`blender_development_artifacts` alongside the CDN paths. Release dates, notes,
licenses, and display size labels came from the existing project catalog rows.

`blender_development_download_catalog` returns the public branch/major/artifact
JSON payload. Its paths begin with `jetbrains/`, matching SACR's program-prefixed
format. Apply `013_project_catalog_cdn_paths.sql` to convert existing catalogs
to this format. Each version has one artifact, so there is no separate build table.
The Ktor API reads this view. The old `project_blender_development_artifacts`
table remains for the legacy importer and should not be used for public download
URLs.

`content_documents` stores legacy JSON and Markdown files under their paths relative
to `sedaia-portfolio-legacy/src/data`, except for the four project catalog files.
Those have product-specific artifact tables and the other catalog tables in
`002_project_catalog.sql`:

| Legacy file                               | Table                                    | Row                    |
| ----------------------------------------- | ---------------------------------------- | ---------------------- |
| `addon-index.json` (`BlenderDevelopment`) | `project_blender_development_artifacts`  | Legacy source row      |
| `addon-index.json` (`SakuraRigUtilities`) | `project_sakura_rig_interface_artifacts` | One downloadable build |
| `code.json`                               | `project_code_cards`                     | One project card       |
| `renders.json`                            | Retired legacy source                    | Not imported           |
| `sacr-index.json`                         | `project_sacr_artifacts`                 | Legacy source row      |

The artifact tables retain source metadata as JSONB alongside typed keys and paths.
`source_artifact_path` records the old branch path plus filename. Set
`published_artifact_path` to the new path in the Sedaia CDN bucket; the import
never overwrites it. Project cards use `source_image_path` and
`published_image_path`. A null published path means that the new location has
not been assigned yet.

The current `project_renders` table is defined by `008_render_catalog.sql`.
Apply that file, then `009_render_catalog_proof.sql` for the proof record from
`render-catalog/images/creations/2026/sherese-camping-with-friends/metadata.csv`,
and `010_render_catalog_seed.sql` for the 57 converted legacy renders from
`/Volumes/SandiskEPSSD/Scripts/combined-render-metadata.csv`.
The schema replacement removes the old render rows; their metadata has already
been converted to the CSV format described in `render-catalog/README.md`.
The legacy project importer no longer writes to `project_renders`.

Existing databases with the former shared `project_addon_artifacts` table use
`003_split_plugin_artifacts.sql` once. Run it in a transaction and inspect both
new tables before committing. The migration preserves every row and drops the
shared table only after its row count matches the two new tables.

The import command creates the tables if needed and upserts changed documents without
removing records that are absent from the source directory:

```sh
node --env-file=.env/neondb apps/business/scripts/import-legacy-data.mjs \
  /Volumes/SandiskEPSSD/CodeProjects/sedaia-portfolio-legacy/src/data
```

Run this command whenever records change; it does not require a site deployment.
Keep `DATABASE_URL` out of Git and browser code. Projects such as SACR should read
published manifests through a read-only HTTPS API rather than connecting to Postgres
from a distributed client.

Validate the four project files without a database connection, then import them:

```sh
npx nx run @sedaia/business:import:project-catalog -- \
  /Volumes/SandiskEPSSD/CodeProjects/sedaia-portfolio-legacy/src/data/json/projects --dry-run
node --env-file=.env/neondb apps/business/scripts/import-project-catalog.mjs \
  /Volumes/SandiskEPSSD/CodeProjects/sedaia-portfolio-legacy/src/data/json/projects
```

The import creates the legacy tables and upserts source fields other than renders. It does not delete
rows absent from the JSON or modify any published path. The four migrated JSON
documents were removed from `content_documents` after their new rows were verified;
the generic importer skips them on future runs.

The legacy JSON still contains old download paths such as
`assets/blender/SACR/Stable`. Public SACR and Blender Development routes read
their normalized catalog tables and views instead of those paths.

`api.sedaia-designs.org` is the intended public API host. Do not use a Vercel
Function on the business site as the published manifest endpoint. The Ktor
service queries this database at runtime, so changing records does not require
a site deployment. Its project routes are documented in `apps/api/README.md`.
