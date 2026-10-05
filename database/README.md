# Content database

## Sakura Character Rig catalog

The current SACR download catalog is defined by `004_sacr_catalog.sql` and
populated by `005_sacr_catalog_seed.sql`, generated from `sacr_catalog.csv`.
Apply the two SQL files in order to the content database. The seed upserts 38
releases and 89 artifacts, including their active Cloudflare R2 `cdn_path`,
byte size, and SHA-256 digest. The `sacr_download_catalog` view returns the
branch/version/build JSON payload. Its `path` values are bucket-relative; an
API may prepend the configured CDN origin when returning download URLs.

The older `project_sacr_artifacts` table contains legacy JSON import data and
is no longer populated by the project catalog importer. It can be retired once
consumers have moved to `sacr_download_catalog`.

`content_documents` stores legacy JSON and Markdown files under their paths relative
to `sedaia-portfolio-legacy/src/data`, except for the four project catalog files.
Those have product-specific artifact tables and the other catalog tables in
`002_project_catalog.sql`:

| Legacy file        | Table                     | Row                    |
|--------------------|---------------------------|------------------------|
| `addon-index.json` (`BlenderDevelopment`) | `project_blender_development_artifacts` | One downloadable build |
| `addon-index.json` (`SakuraRigUtilities`) | `project_sakura_rig_interface_artifacts` | One downloadable build |
| `code.json`        | `project_code_cards`      | One project card       |
| `renders.json`     | `project_renders`         | One render             |
| `sacr-index.json`  | `project_sacr_artifacts`  | One downloadable build |

The artifact tables retain source metadata as JSONB alongside typed keys and paths.
`source_artifact_path` records the old branch path plus filename. Set
`published_artifact_path` to the new path in the Sedaia CDN bucket; the import
never overwrites it. Project cards and renders follow the same pattern with
`source_image_path` and `published_image_path`. Null published paths mean that
the new location has not been assigned yet.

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

The import creates the five tables and upserts source fields. It does not delete
rows absent from the JSON or modify any published path. The four migrated JSON
documents were removed from `content_documents` after their new rows were verified;
the generic importer skips them on future runs.

For example, assign a new SACR download path without changing the legacy JSON:

```sql
UPDATE project_sacr_artifacts
SET published_artifact_path = 'downloads/blender/sacr/stable/SACR.R7.4.1.zip'
WHERE rig_key = 'SACR'
  AND branch_key = 'stable'
  AND version_key = 'R7.4.1'
  AND build_key = 'Packaged';
```

The legacy JSON still contains old download paths such as
`assets/blender/SACR/Stable`. The Ktor API can read `published_artifact_path`
and add the CDN origin when serving manifests. It should not publish an old
`source_artifact_path` as though it were a current download location.

`api.sedaia-designs.org` is the intended public API host. Do not use a Vercel
Function on the business site as the published manifest endpoint. The Ktor
service can query this database at runtime, so changing records will not
require a site deployment. The endpoint path and response contract are still
to be defined with the Ktor service.
