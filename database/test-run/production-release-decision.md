# Production database release record

**Prepared:** 2026-10-16 UTC. **Target:** Neon project
`royal-thunder-75739462`, branch `main` (`br-long-bonus-b710ckdd`), database
`neondb`. The user approved the operation, and the release log below records
the production writes and verification.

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

## Approved operation performed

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

## Approval and outcome

The user explicitly approved the production baseline and `015` application on
2026-10-15 local time. Both operations completed on 2026-10-16 UTC. No API or
frontend deployment was part of this database release.

### Release log

- 2026-10-16 03:24 UTC — Confirmed the checked-out `baseline.sql` and `015`
  SHA-256 values above. A read-only transaction connected to the reviewed
  unpooled production `main` host and PostgreSQL 18.6 `neondb`. There was no
  ledger, shared legacy table, or retired project table. Counts were 38 SACR
  releases, 89 SACR artifacts, 12 Blender artifacts, 58 renders, 10 rig
  artifacts, and 20 content documents. The three view shapes were object,
  object, and array. View MD5 digests were
  `9782623152ed1777dc33af9c52d85324`,
  `4318edf7383f915654167fcd0bc6a4a2`, and
  `016174a32061683ad143e0c4a51e408b`. The read-only transaction was
  rolled back. No production write had occurred at this checkpoint.
- 2026-10-16 03:25 UTC — Created the fresh release backup
  `sedaia-content-db-main-20261016T032434Z.dump` (63,797 bytes, SHA-256
  `c5ff334be28ec8a24e06b5a89d6b679129b84a5fd5e56b892000742d79e8e9c0`).
  The Mac and Proton copies have identical SHA-256 values. File Provider
  reported uploaded, not uploading, not paused, and no unresolved conflict.
  The backup job pruned one older Mac archive after confirming its Proton copy;
  the five-copy local retention rule remains in effect. A network-isolated
  PostgreSQL 18 container restored this exact archive with
  `--no-owner --no-acl --exit-on-error --single-transaction`. Restored counts
  were 38, 89, 12, 58, 10, and 20; all three view digests matched the
  03:24 UTC production read-only values. The disposable container was removed.
- 2026-10-16 03:25 UTC — The production `existing-current` precheck found no
  applied entries and exactly the expected `001`, `002`, `004`–`015` pending
  sequence. The approved `baseline --through 14 --reviewed 14` completed and
  recorded 13 historical identities, excluding legacy-only `003`, without
  replaying their SQL. `015` has not yet been applied at this checkpoint.
- 2026-10-16 03:26 UTC — Post-baseline `check` showed the expected 13 applied
  identities and only `015` pending. The approved `015` applied successfully
  in one transaction. The runner then passed all 15 catalog assertions:
  counts 38/89/12/58, required view shapes and fields, branch keys, render
  length 58, and zero duplicate SACR or Blender CDN paths. Final independent
  ledger and catalog verification follows.
- 2026-10-16 03:26 UTC — `npx nx run database:validate-migrations -- --path
  existing-current` passed against production. A final `check` found 14
  applied entries and no pending migrations. An independent read-only query
  matched every ledger name and checksum to the checked historical manifest,
  confirmed no shared or retired project table exists, and found the three
  view digests unchanged from the pre-release inventory. The transaction was
  rolled back. The production database release is complete.
