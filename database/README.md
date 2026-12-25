# Content database

PostgreSQL on Neon, queried at runtime by the API (`apps/api-worker`) through
Hyperdrive. Changing rows does not require a site or API deployment.

## Layout

| Path                | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NNN_name.sql`      | Numbered migrations from `001`; `016_admin_panel.sql` adds the admin panel and `/v2` renders, `017_release_management.sql` the `/v2` release tables, `018_ci_keys.sql` CI keys, project managers, account emails and invites (`admin.users.email`, `admin.invites`), `019_user_avatars.sql` the avatar key on `admin.users`, `020_audit_reviews.sql` the audit log's session and subject columns and `admin.audit_reviews`, `021_audit_report_once.sql` one report per audit entry |
| `migrate.mjs`       | Migration runner (`check`, `apply`, `verify-catalog`)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `migrations.mjs`    | Loading, ledger validation, and catalog checks (`migrations.test.mjs`)                                                                                                                                                                                                                                                                                                                                                                                                             |
| `pg-client.mjs`     | Minimal `pg` wrapper used by the scripts                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `create-root.mjs`   | Creates the admin panel's root account                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `passwords.mjs`     | Admin password hashing, matching the API's (`passwords.test.mjs`)                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `dev/compose.yaml`  | Disposable local PostgreSQL                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `render-catalog.md` | Render fields, CDN layout, and data entry rules                                                                                                                                                                                                                                                                                                                                                                                                                                    |

`001`–`015` are the files production's ledger records, byte for byte, so their
checksums match it. Number `003` is retired: `003_split_plugin_artifacts.sql`
was a one-off upgrade for databases older than production and never entered
its ledger. Importers, rehearsal records, and the legacy upgrade path were
removed on 2026-11-17 and remain in Git history.

`016_admin_panel.sql` combines the former `016`–`024`, which never reached
production, into one file (2026-11-28). A local database that applied those
files has ledger entries the runner no longer knows; rebuild it with
`npx nx run database:dev-reset` and `dev-migrate`.

## How migrations work

The runner keeps a `schema_migrations` ledger of applied names and checksums.
The ledger must match the numbered files in order; `apply` runs each pending
file and its ledger entry in one transaction, so a failed file rolls back and
can be retried. A database without a ledger must be empty: `apply` creates the
ledger and runs every file from `001`.

The runner rejects changed checksums, missing or reordered history, gaps in
numbering, and the retired number `003`. Never edit an applied migration; add
a new numbered file instead, continuing from the highest number.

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

`dev-migrate` hardcodes the local connection string, so it cannot reach Neon,
and it is safe to rerun. To point `wrangler dev` at it, set
`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` in
`apps/api-worker/.env` to the value in `.env.example`.

`database/dev/releases_seed.sql` copies the legacy SACR and Blender Development
rows into the release tables from `017`, inside the database it runs in, and is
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
2. Take a fresh production backup:
   `/opt/homebrew/bin/node ~/Documents/SedaiaBackups/backup-to-proton.mjs --force`.
   Verify its SHA-256 and Proton Drive upload, and restore it to a disposable
   database to confirm it works.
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

The Mac LaunchAgent `com.sedaia.database-backup` checks hourly and, when the
latest archive is at least 24 hours old, dumps production (unpooled
connection) to `~/Documents/SedaiaBackups/` and copies it to Proton Drive
`SedaiaBackups/`. It keeps the five newest Mac archives, removing an older one
only after its Proton copy matches by SHA-256 and reports uploaded. Check
`backup.log` and `backup-error.log` there. It needs the Mac awake, Docker
running, the project's `.env/neondb` at the path the job expects, and Proton
Drive syncing. It has no external failure alert.

## Catalog

The API reads views, not tables:

| View                                   | Payload                                                                             | CDN path prefix                 |
| -------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------- |
| `sacr_download_catalog`                | SACR branches → versions → builds                                                   | `blender/sakura-character-rig/` |
| `blender_development_download_catalog` | Blender Development branches → majors                                               | `jetbrains/blender-pycharm/`    |
| `render_catalog`                       | Renders, newest first                                                               | See `render-catalog.md`         |
| `release_catalog`                      | One row per project (`/v2`): branches → releases → builds, and marketplace listings | The project's `cdn_prefix`      |

`release_catalog` reads the `/v2` release tables from `017_release_management.sql`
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
