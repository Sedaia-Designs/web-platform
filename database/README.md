# Content database

PostgreSQL on Neon, queried at runtime by the API (`services/api-worker`) through
Hyperdrive. Changing rows does not require a site or API deployment.

## Layout

| Path                      | Purpose                                                                                                                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NNN_name.sql`            | Numbered migrations from `001`; `016_admin_panel.sql` adds the admin schema (accounts, invites, storage, CI keys, the audit log and its reviews), the `/v2` render and release tables, and the `sedaia_admin_api` and read-only `sedaia_backup` roles' grants |
| `migrate.mjs`             | Migration runner (`check`, `apply`, `verify-catalog`)                                                                                                                                                                                                         |
| `migrations.mjs`          | Loading, ledger validation, and catalog checks (`migrations.test.mjs`)                                                                                                                                                                                        |
| `pg-client.mjs`           | Minimal `pg` wrapper used by the scripts                                                                                                                                                                                                                      |
| `create-root.mjs`         | Creates the admin panel's root account                                                                                                                                                                                                                        |
| `passwords.mjs`           | Admin password hashing, matching the API's (`passwords.test.mjs`)                                                                                                                                                                                             |
| `backup-role.db.test.mjs` | Checks `sedaia_backup` reads every table and writes none, on the dev container (`database:test-db`)                                                                                                                                                           |
| `dev/compose.yaml`        | Disposable local PostgreSQL                                                                                                                                                                                                                                   |
| `render-catalog.md`       | Render fields, CDN layout, and data entry rules                                                                                                                                                                                                               |

`001`–`015` are the files production's ledger records, byte for byte, so their
checksums match it. Number `003` is retired: `003_split_plugin_artifacts.sql`
was a one-off upgrade for databases older than production and never entered
its ledger. Importers, rehearsal records, and the legacy upgrade path were
removed on 2026-11-17 and remain in Git history.

`016_admin_panel.sql` combines the former `016`–`024`, which never reached
production, into one file (2026-11-28), and again the later `016`–`021`
(2026-12-25). A local database that applied those
files has ledger entries the runner no longer knows; rebuild it with
`npx nx run database:dev-reset` and `dev-migrate`.

## How migrations work

The runner keeps a `schema_migrations` ledger of applied names and checksums.
The ledger must match the numbered files in order; `apply` runs each pending
file and its ledger entry in one transaction, so a failed file rolls back and
can be retried. A database without a ledger must be empty: `apply` creates the
ledger and runs every file from `001`.

The runner rejects changed checksums, missing or reordered history, gaps in
numbering, and the retired number `003`.

```sh
DATABASE_URL=... node database/migrate.mjs check
DATABASE_URL=... node database/migrate.mjs apply --approved apply
DATABASE_URL=... node database/migrate.mjs verify-catalog
```

`apply` and `verify-catalog` finish with catalog checks: each catalog table has
rows, the render view lists every render, the view JSON shapes and fields are
intact, and no CDN path is duplicated. They check structure rather than exact
row counts, because catalog rows change through normal data updates (and later
the admin panel), not through migrations.

### Editing or adding a migration

"Applied" means in production's ledger: the files listed in
`productionLedger` in `production-ledger.mjs`, `001`–`016` today
(`016_admin_panel.sql` reached production on 2026-12-28). Never edit those;
their checksums must keep matching.

Every file after them is pending, and today there is none, so the next schema
change starts a new file, `017_<name>.sql`. Once one is pending, change the
schema by editing it in place, even when the local
container has applied it. Put each change where it belongs: a new column in
its table's `CREATE TABLE`, a new table beside the ones it relates to, and its
grant with the others at the end. Then rebuild the container (the
`reset-dev-db` skill).

Add a new numbered file only when:

- production's ledger has every existing file, so none is pending, or
- a statement can't share a transaction with the pending file's statements,
  because each file runs in one transaction. For example, a value added with
  `ALTER TYPE … ADD VALUE` that the same file then uses, or
  `CREATE INDEX CONCURRENTLY`. The new file holds only those statements, and
  starts with a comment saying why it is separate.

When a pending file reaches production, add its name and checksum to
`productionLedger` in the same change, so it is treated as applied from then
on.

While a file is pending, CI deploys everything else that a push to `main`
changed but holds back `api-worker`: `node database/pending-migrations.mjs`
lists the pending files and exits 1. Apply the migration to production, record
it in `productionLedger`, and push; that push deploys the API.

## Local development database

`dev/compose.yaml` runs PostgreSQL 18 (Neon's major version) on
`127.0.0.1:5432` with the dev-only login `sedaia:sedaia_dev`, database
`sedaia`. Docker must be running.

From WebStorm or IntelliJ, run **DB: Local Test** (`.run/DB_ Local Test.run.xml`), a
Docker Compose run configuration. It starts Postgres, then a one-shot `seed` container
that applies every migration and resets the admin test account before exiting. Postgres
keeps running and can be stopped, restarted or removed from the Services tool window.

```sh
npx nx run database:dev-migrate  # start it and apply every migration
npx nx run database:dev-seed     # also seed the admin test account (sakurasedaia / password)
npx nx run database:dev-down     # stop it, keeping its data
npx nx run database:dev-reset    # stop it and delete its data
```

`dev-seed` creates or resets the sudoer `sakurasedaia` with password `password` for working
on the admin login. Run `node database/dev/seed-admin.mjs --temporary` instead to
give it a temporary password, which starts the account-setup flow. The script
refuses any database that isn't on localhost.

`python3 database/dev/creation_renders_seed.py --apply` fills the `/v2`
`creation_renders` table from the live `/v1` render catalog, measuring each
image on the CDN (needs Pillow). It only reaches the dev container and is safe
to rerun. Without `--apply` it writes `creation_renders_seed.sql` for applying
to production by hand.

`node database/dev/seed-render-states.mjs` then puts four of those renders into
the states the admin render list shows, with dates that never arrive:
`sakura-sunset` deleted (purged on 9999-12-31), `sakura-couch` deleted with its
grace period over (2000-01-01, so it can't be restored; `wrangler dev` purges
only when triggered by hand), `frozen-phoenix` scheduled to
publish on 9999-12-31, and `nether-honeymoon` unpublished. It copies their files
from the CDN into `wrangler dev`'s local R2 bucket, since the folder a render's
files are read from moves with its state. Rerun it to reset them after a restore
or publish in the admin panel. `npx nx run database:dev-seed-renders` runs both
render seeds in order.

`npx nx run database:test-db` migrates the container, then checks that `sedaia_backup`,
the role the backups dump as, can read every table and sequence in `public` and `admin`
and write none. It skips when `TEST_DATABASE_URL` is unset and refuses a database that
isn't on localhost. Everything it creates is rolled back.

`dev-migrate` hardcodes the local connection string, so it cannot reach Neon,
and it is safe to rerun. To point `wrangler dev` at it, set
`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` in
`services/api-worker/.env` to the value in `.env.example`.

`database/dev/releases_seed.sql` copies the legacy SACR and Blender Development
rows into the release tables from `016`, inside the database it runs in, and is
safe to rerun; apply it to production by hand. `releases_seed_check.sql` then
lists any differences from the legacy tables (none expected).
`npx nx run database:dev-seed-releases` runs both against the dev container.

A migration that changes after the dev container applied it leaves the
container stale: `dev-migrate` refuses it ("Changed checksum"), and API routes
that read the new tables or columns fail. Rebuild it with `dev-reset`, then
`dev-seed`, `dev-seed-renders` and `dev-seed-releases`. The `reset-dev-db`
Claude Code skill does this and checks the result.

To work with a copy of production instead, run `dev/prod_copy.py`. It starts a
separate container, `sedaia-prod-copy` on `127.0.0.1:5433`, so the dev
container above is left alone, and restores production into it:

```sh
python3 database/dev/prod_copy.py                    # fresh read-only pg_dump via .env/neondb
python3 database/dev/prod_copy.py --from-dump FILE   # a custom-format archive, e.g. a backup
python3 database/dev/prod_copy.py --replace          # rebuild an existing copy
```

It prints the connection string to use with `migrate.mjs` or `wrangler dev`. The
copy keeps production's ledger, so `check` and `apply` against it rehearse a
release.

## Releasing a migration

1. Run the new migration against a disposable database first: the local
   container (fresh, or restored from a production dump) or an isolated Neon
   branch. Never rehearse against production.
2. Take a fresh copy of production with `python3 database/dev/prod_copy.py`, and
   rehearse the migration on it if step 1 didn't use that copy. Then confirm the
   newest archive in the `sedaia-db-backups` bucket is under a day old, in the
   Cloudflare dashboard. The uptime monitor's `backup` check only shows it is
   under 36 hours old.
3. Against production, run `check`, review the pending names, then
   `apply --approved apply` and `verify-catalog`.
4. Apply schema changes before deploying API code that depends on them.
   Deployment workflows never run the runner.

## Creating the root account

The admin panel's first account is made by hand, once per database, after the
migrations:

```sh
DATABASE_URL=... node database/create-root.mjs --username NAME --display-name "NAME" --approved create
```

It prints a random temporary password once. Sign in with it within 24 hours to
choose a password and enroll a passkey. The script refuses when a root account
already exists; the database allows only one.

If the temporary password expires or is lost first, replace it with
`node database/create-root.mjs --reissue --approved create`. That works only until
the account's password has been changed. Both are recorded in `admin.audit_log`.

Connect as the database owner, not `sedaia_admin_api`. For local development use
`dev/seed-admin.mjs` instead.

## Backups

`sedaia-backup` dumps the database once a day at 03:17 UTC: `pg_dump --format=custom`
as the read-only `sedaia_backup` role, streamed into the private R2 bucket
`sedaia-db-backups`. Each archive is named `sedaia-content-db-main-<YYYYMMDDTHHMMSSZ>.dump`
(UTC) and the bucket deletes it 30 days after upload. The Worker's README covers
how a run works, and its deploy and bucket setup:
[services/backup-worker/README.md](../services/backup-worker/README.md).

The uptime monitor's `backup` check asks `sedaia-backup` for the newest archive's
upload time and alerts when it is over 36 hours old. A failed ask keeps the last
verdict, so a broken backup Worker does not alert by itself. Check the bucket
in the Cloudflare dashboard if in doubt.

To restore an archive into the local copy, from the repository root:

```sh
(cd services/backup-worker && npx wrangler r2 object get sedaia-db-backups/<name> --remote --file <absolute path>)
python3 database/dev/prod_copy.py --from-dump <absolute path>
```

The archive holds personal data: keep the file outside the repository and delete it
when you have finished.

## Catalog

The API reads views, not tables:

| View                                   | Payload                                                                             | CDN path prefix                 |
| -------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------- |
| `sacr_download_catalog`                | SACR branches → versions → builds                                                   | `blender/sakura-character-rig/` |
| `blender_development_download_catalog` | Blender Development branches → majors                                               | `jetbrains/blender-pycharm/`    |
| `render_catalog`                       | Renders, newest first                                                               | See `render-catalog.md`         |
| `release_catalog`                      | One row per project (`/v2`): branches → releases → builds, and marketplace listings | The project's `cdn_prefix`      |

`release_catalog` reads the `/v2` release tables from `016_admin_panel.sql`
(`release_projects`, `release_branches`, `releases`, `release_builds`,
`release_status_labels`), which the admin panel
edits; see `.scratchbook/release-management-plan.md`. It lists releases whose
publish date has arrived and that aren't hidden or being deleted, highest
version first, with only their published builds. The legacy SACR and Blender
Development tables below stay as `/v1` reads them until its cutover.

SACR artifacts (`sacr_artifacts`) and Blender Development artifacts
(`blender_development_artifacts`) store each file's CDN path, byte size, and
SHA-256. The API prepends the CDN origin and `/downloads/` to artifact paths.
SACR builds display Pack, then Standard (including legacy `default`), then
Lite, then any others. The business download component uses each artifact's
`buildKey` with the API's redirect route; the display label is not always the
key.

`content_documents` holds data from the retired legacy importers. No app
currently reads it.

Keep `DATABASE_URL` out of Git and browser code. Distributed clients such as
SACR read the public HTTPS API, never Postgres directly.
