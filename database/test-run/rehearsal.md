# Fresh database rehearsal — 2026-10-15

Target: disposable local PostgreSQL 16.15 container (`postgres:16-alpine`),
published only on `127.0.0.1:59390`. The container used ephemeral storage and
was stopped after verification. No production database or credentials were used.

Commands (with `DATABASE_URL=postgresql://postgres@127.0.0.1:59390/postgres`):

```sh
node database/migrate.mjs apply --path fresh --approved apply
NX_ISOLATE_PLUGINS=false NX_DAEMON=false npx nx run database:validate-migrations -- --path fresh
node database/migrate.mjs check --path fresh
node database/migrate.mjs apply --path fresh --approved apply
```

All four commands passed. The first apply recorded 13 migrations: `001`, `002`,
and `004`–`014`. The ledger contained no `003` entry and no malformed SHA-256
checksum. Its application timestamps ranged from
`2026-10-16 01:03:57.865598+00` to `2026-10-16 01:03:57.966208+00`.
The check reported no pending migrations; the second apply reported “No pending
migrations.”

Catalog validation passed: 38 SACR releases, 89 SACR artifacts, 12 Blender
Development artifacts, 58 renders, expected JSON view shapes and fields, all
expected branches, and zero duplicate CDN paths in either download catalog.

After adding `015_retire_unused_project_tables.sql`, the fresh path was rerun
in a new disposable PostgreSQL 16 container on `127.0.0.1:59391`. The same
four commands passed: `apply --path fresh --approved apply`, the Nx
`database:validate-migrations` target, the Nx `database:check-migrations`
target, and a repeat `apply`. The first run applied 14 migrations (`001`,
`002`, `004`–`015`), with no `003`. The repeat reported no pending migrations.
All 15 catalog checks passed. A direct schema query found none of the three
retired tables after `015`. The container was stopped and removed.

This rehearsal covers the empty-database path. The existing-current branch
rehearsal is recorded in `production-like-rehearsal.md`; the production
read-only inventory remains pending.

## Compact baseline rehearsal

After retiring individual `001`–`014` SQL files, a fresh disposable PostgreSQL
16.15 database was built with the old files and dumped without the ledger.
The resulting `baseline.sql` was restored into a second disposable database.
Normalized dumps of the two databases were byte-identical (SHA-256
`f5b7fb2f7ae59109ddfe84a493e10e4a5eb15239d483a9a14f878e9fde70f2fb`).

On a third empty database, the compacted runner command
`node database/migrate.mjs apply --path fresh --approved apply` applied
`baseline.sql`, recorded 14 original identities and checksums, and passed all
15 catalog checks. `npx nx run database:validate-migrations -- --path fresh`
passed. On the original fresh database, whose ledger was created before
compaction, `npx nx run database:check-migrations -- --path fresh` reported no
pending entries. No production database was used.

The same compact fresh install was also applied to a disposable PostgreSQL 18
container, matching the Neon project's major version. The apply command, Nx
`database:validate-migrations`, and Nx `database:check-migrations` all passed;
the ledger had 14 entries and no pending migration. The container was removed.
