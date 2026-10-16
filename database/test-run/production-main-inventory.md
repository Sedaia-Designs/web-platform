# Production `main` inventory and backup review

**Observed:** 2026-10-16 02:45 UTC. **Scope:** read-only SQL and Neon API/CLI
metadata. No migration, baseline, snapshot, restore, deployment, or data write
was performed. The configured `sedaia-content-db` PostgreSQL endpoint was
matched to project `royal-thunder-75739462`, default branch `main`
(`br-long-bonus-b710ckdd`) by the Neon endpoint listing. The SQL connection
reported PostgreSQL 18.6 and database `neondb`. Connection credentials are not
recorded here.

## Schema and catalog

- `schema_migrations` does not exist. The shared
  `project_addon_artifacts` table does not exist.
- The retired `project_blender_development_artifacts`, `project_code_cards`,
  and `project_sacr_artifacts` tables do not exist. The retained
  `project_sakura_rig_interface_artifacts` table has 10 rows.
- `sacr_releases`: 38 rows; `sacr_artifacts`: 89;
  `blender_development_artifacts`: 12; `project_renders`: 58;
  `content_documents`: 20.
- `sacr_download_catalog`, `blender_development_download_catalog`, and
  `render_catalog` exist as views with one JSONB `data` column each. Their
  top-level JSON shapes, expected branch keys, required artifact/render
  fields, and 58 render items match the catalog assertions. Neither artifact
  table has duplicate `cdn_path` values.
- A read-only Neon schema diff from `main` to the isolated
  `test/migration-rehearsal-20261015` branch showed only the new
  `schema_migrations` table and primary key. That branch has the reviewed
  `001`, `002`, `004`–`014` baseline and applied `015`; its catalog validation
  passed separately. This supports the `existing-current` path through `014`,
  with `003` excluded and `015` pending. The `015` SQL has no existing table
  to drop on this production schema, but it still requires release approval.

The checked `baseline.sql` SHA-256 is
`12c54f060c1446dc4c20a0b9a1a169043b40c686efd126fc14e08f5bf955076d`.
The pending `015_retire_unused_project_tables.sql` SHA-256 is
`de0f290b84f8c83537c79ab3dd5f4a677cf2050cb0bc1a5b01a77b7fc61237c6`.
The historical manifest contains the identities and checksums for `001`–`015`;
the approved baseline would record `001`, `002`, and `004`–`014` without
replaying SQL. Its exact per-migration checksums are in
`historical-migrations.json`.

## Recovery review

- Project metadata reports `history_retention_seconds: 21600` (six hours).
  [Neon documents](https://neon.com/blog/announcing-point-in-time-restore)
  that point-in-time restore is limited to the configured history window.
- The project snapshot list is empty, and the `main` automatic snapshot
  schedule is empty. No independent logical backup or completed restore test
  was established in this review. [Neon documents](https://neon.com/blog/three-ways-to-use-your-snapshots)
  snapshots as recovery points outside the point-in-time history window.
- The rehearsal branch is a temporary child of `main` and is scheduled to
  expire on 2026-10-17 at 02:00 UTC. It is not an agreed production recovery
  point.

**Release gate:** Before any production baseline or `015` application, create
and verify a pre-change recovery point, agree on its retention and restore
procedure, and approve the exact migration identities/checksums and commands.
A fresh read-only inventory should confirm the schema and counts immediately
before the write, since this review is a point-in-time observation. No
production write is authorized by this inventory.

**Later backup evidence:** A production dump was restored successfully, copied
to Proton Drive, and a local daily backup job was installed; see
[`production-backup-verification.md`](production-backup-verification.md). A
fresh backup is still required immediately before a later production write.
