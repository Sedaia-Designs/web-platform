# Content database

`content_documents` stores each legacy JSON or Markdown file under its path relative to
`sedaia-portfolio-legacy/src/data`. The JSON is stored as JSONB and changelogs as text.
For example, the SACR manifest is `json/projects/sacr-index.json`.

The import command creates the table if needed and upserts changed documents without
removing records that are absent from the source directory:

```sh
node --env-file=.env/neondb apps/business/scripts/import-legacy-data.mjs \
  /Volumes/SandiskEPSSD/CodeProjects/sedaia-portfolio-legacy/src/data
```

Run this command whenever records change; it does not require a site deployment.
Keep `DATABASE_URL` out of Git and browser code. Projects such as SACR should read
published manifests through a read-only HTTPS API rather than connecting to Postgres
from a distributed client.

The legacy JSON still contains old download paths such as
`assets/blender/SACR/Stable`. The future Ktor API should convert those paths to
the bucket's `downloads/blender/sacr/stable` structure and add absolute
`downloadUrl` values before serving manifests.

`api.sedaia-designs.org` is the intended public API host. Do not use a Vercel
Function on the business site as the published manifest endpoint. The Ktor
service can query this database at runtime, so changing records will not
require a site deployment. The endpoint path and response contract are still
to be defined with the Ktor service.
