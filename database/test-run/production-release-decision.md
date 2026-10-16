# Production database release decision

**Prepared:** 2026-10-16 UTC. **Target:** Neon project
`royal-thunder-75739462`, branch `main` (`br-long-bonus-b710ckdd`), database
`neondb`. This record proposes operations; it does not authorize or record a
production write.

## Reviewed state and change

The read-only [production inventory](production-main-inventory.md) found no
`schema_migrations` ledger or retired project tables. The schema, three catalog
views, and counts matched the isolated
[existing-current rehearsal](production-like-rehearsal.md) through `014`.
The proposed baseline records the 13 already-applied identities `001`, `002`,
and `004`–`014` without running their SQL. Migration `003` is excluded because
the production database has no shared legacy artifact table. Then the runner
applies `015_retire_unused_project_tables.sql` in one transaction and records
its checksum. On the inventoried schema, `015` has no table to drop; if any of
its three target tables appears with rows, the migration aborts and preserves
the rows.

- Checked fresh baseline SHA-256: `12c54f060c1446dc4c20a0b9a1a169043b40c686efd126fc14e08f5bf955076d`.
- Pending `015` SHA-256: `de0f290b84f8c83537c79ab3dd5f4a677cf2050cb0bc1a5b01a77b7fc61237c6`.
- The exact 13 historical names and checksums are in
  [`historical-migrations.json`](../historical-migrations.json). The runner
  checks those values before application and checks the ledger afterward.
- Expected post-application ledger: 14 rows, no `003`, no pending migrations.
  Expected catalog counts: 38 SACR releases, 89 SACR artifacts, 12 Blender
  artifacts, and 58 renders; the three JSON catalog views retain their
  validated shapes.

## Required release-time preflight

1. Confirm the checked-out source and migration file hashes above. Connect to
   the exact unpooled production `main` endpoint and repeat the read-only
   inventory: ledger absence, target tables, catalog counts, and view shapes.
   Stop if the state differs from the reviewed inventory.
2. Run `/opt/homebrew/bin/node ~/Documents/SedaiaBackups/backup-to-proton.mjs --force` to create a new
   custom-format production dump. Verify its SHA-256, restore it in a disposable
   network-isolated PostgreSQL 18 database, compare counts and catalog view
   digests, and confirm its Proton Drive copy reports uploaded with the same
   hash. Record the backup filename and hash in the release log. The existing
   [backup review](production-backup-verification.md) proves the procedure,
   but an old archive is not the release recovery point.
3. Confirm explicit approval for the exact baseline and `015` application
   described here. The operations below are manual and must not run from a
   frontend or API deployment.

## Approved operation, when authorized

With `DATABASE_URL` set only in the operator's process to the verified
unpooled production `main` endpoint:

```sh
node database/migrate.mjs check --path existing-current
node database/migrate.mjs baseline --path existing-current --through 14 --reviewed 14
node database/migrate.mjs check --path existing-current
node database/migrate.mjs apply --path existing-current --approved apply
NX_ISOLATE_PLUGINS=false NX_DAEMON=false npx nx run database:validate-migrations -- --path existing-current
node database/migrate.mjs check --path existing-current
```

Record the ledger names, checksums, catalog counts, view checks, and any error.
Stop on a mismatch; do not adjust the ledger or bypass the nonempty-table guard.
If production application fails, retain the verified dump and investigate
before retrying. Restore to production only under a separate recovery decision.

## Current decision

Production baseline and `015` application: **pending explicit approval**.
No production migration or deployment has occurred for this release record.
