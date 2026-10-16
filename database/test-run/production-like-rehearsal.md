# Existing-current rehearsal on isolated Neon branch

**Date:** 2026-10-15. **Source:** `sedaia-content-db` Neon project
`royal-thunder-75739462`, child branch `test/migration-rehearsal-20261015`
(`br-raspy-night-b7zarf11`) of `main` (`br-long-bonus-b710ckdd`). The child
branch expires on 2026-10-17 at 02:00 UTC. All SQL writes in this rehearsal
were directed to the child branch. No production `main` connection was used.
The connection string was held in a mode-0600 temporary file outside Git and
was never printed.

## Read-only inventory before baseline

- PostgreSQL 18; no `schema_migrations` table and no shared
  `project_addon_artifacts` table.
- Current public catalog tables and views were present. Row counts were 38
  SACR releases, 89 SACR artifacts, 12 Blender Development artifacts, and 58
  renders. All 15 catalog/view assertions passed.
- Three tables created by historical `002` were absent by design:
  `project_blender_development_artifacts`, `project_code_cards`, and
  `project_sacr_artifacts`. They are retired legacy import tables and were not
  restored. `project_sakura_rig_interface_artifacts` remained with 10 rows.

## Commands and results

The commands below used `DATABASE_URL` sourced from the private temporary file
for **this child branch only**; the URL itself is omitted.

```sh
DATABASE_URL="$(cat /private/tmp/sedaia-neon-rehearsal-url)" node database/migrate.mjs check --path existing-current
DATABASE_URL="$(cat /private/tmp/sedaia-neon-rehearsal-url)" node database/migrate.mjs baseline --path existing-current --through 14 --reviewed 14
DATABASE_URL="$(cat /private/tmp/sedaia-neon-rehearsal-url)" NX_ISOLATE_PLUGINS=false npx nx run database:check-migrations -- --path existing-current
DATABASE_URL="$(cat /private/tmp/sedaia-neon-rehearsal-url)" node database/migrate.mjs apply --path existing-current --approved apply
DATABASE_URL="$(cat /private/tmp/sedaia-neon-rehearsal-url)" NX_ISOLATE_PLUGINS=false npx nx run database:validate-migrations -- --path existing-current
DATABASE_URL="$(cat /private/tmp/sedaia-neon-rehearsal-url)" NX_ISOLATE_PLUGINS=false npx nx run database:check-migrations -- --path existing-current
DATABASE_URL="$(cat /private/tmp/sedaia-neon-rehearsal-url)" node database/migrate.mjs apply --path existing-current --approved apply
```

The first check reported 13 pending files (`001`, `002`, `004`–`014`). The
reviewed baseline recorded those 13 identities and checksums without replaying
their SQL. After `015_retire_unused_project_tables.sql` was added, the next
check reported only `015` pending. Applying it succeeded; its empty-table guard
found no legacy rows to discard. The three retired tables remained absent.
All catalog checks passed after application. A final Nx validation, Nx
`check`, and repeat `apply` passed, with no pending migrations. The ledger contains 14 entries:
`001`, `002`, and `004`–`015`, with no `003` entry.
The three retired tables remained absent; the rig interface table retained its
10 rows.

Running the retired `import-project-catalog.mjs` against this child branch was
rejected before its schema or row writes with `The legacy project catalog
importer cannot run against a current catalog database` (expected exit 1).

The branch baseline records a reviewed logical history, including historical
`002` tables that had already been intentionally retired. Production must have
its own read-only inventory and explicit baseline approval. This branch result
is evidence for that decision, not authorization to write to production.
