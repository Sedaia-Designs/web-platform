# Legacy conversion fixture rehearsal — 2026-10-15

Target: a disposable local PostgreSQL 16.15 container, published only on
`127.0.0.1:59503`. This is a synthetic fixture, not a copy of production.
No production database or credentials were used.

Setup: applied `001_content_documents.sql` and `002_project_catalog.sql`
directly, then loaded [`legacy-fixture.sql`](legacy-fixture.sql). The fixture
contained two rows in the former shared `project_addon_artifacts` table, one
for Blender Development and one for Sakura Rig Utilities. Both used the old
`dev` branch and distinct source checksums.

Commands (with `DATABASE_URL=postgresql://postgres@127.0.0.1:59503/postgres`):

```sh
node database/migrate.mjs baseline --path existing-legacy --through 2 --reviewed 2
node database/migrate.mjs apply --path existing-legacy --approved apply
NX_ISOLATE_PLUGINS=false NX_DAEMON=false npx nx run database:validate-migrations -- --path existing-legacy
node database/migrate.mjs check --path existing-legacy
```

All commands passed. The ledger contains `001`–`014`, including `003`, and
reports no pending migrations. After conversion, the shared table is absent;
each product table contains one fixture row. Both source checksums were
preserved and both branch keys changed from `dev` to `development`. The catalog
checks passed: 38 SACR releases, 89 SACR artifacts, 12 Blender artifacts,
58 renders, expected view shapes and fields, and zero duplicate CDN paths.

The container was stopped and removed after verification. A production-like
rehearsal still needs an isolated branch or sanitized dump of the actual
existing schema and representative data. This fixture cannot establish the
correct production baseline or detect production-specific drift.

**Later migration note:** This rehearsal preceded `015`, which retires empty
legacy project tables. The converted Blender row in this fixture makes its
table nonempty, so `015` is expected to stop until those rows are reviewed and
archived or reconciled. The successful result above establishes the `003`
conversion through `014`, not a completed `015` legacy retirement.

After SQL compaction, the fixture was repeated on disposable PostgreSQL 16.15
using the executable SQL retained in `historical-migrations.json`. The runner
applied `003`–`014`, then `015` failed with `Cannot retire nonempty legacy table
project_blender_development_artifacts` (expected). The ledger held 14 entries
through `014` with no `015`; both converted fixture tables retained one row.
