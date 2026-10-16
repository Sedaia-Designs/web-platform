# Production backup and restore verification

**Date:** 2026-10-16 UTC. **Source:** Neon `sedaia-content-db` production
`main`, unpooled endpoint. No production schema or data write was made.

PostgreSQL 18 `pg_dump` created a custom-format archive at
`/Users/Sakura/Documents/SedaiaBackups/sedaia-content-db-main-pre-migration-20261016T030152Z.dump`.
The archive is outside Git and on the Mac's internal drive, separate from the
external project SSD. FileVault reported **On**. The backup directory has
mode `0700` and the archive had mode `0600`. This original local copy was later
rotated out under the five-copy retention rule; its verified Proton copy
remains available.

- Archive size: 63,797 bytes.
- SHA-256: `3369283c50357f9a2d5db511449fd319a36ea7adf987765ab75d1f5b64b9c07e`.
- `pg_restore --list` read the archive successfully.
- A disposable PostgreSQL 18 container with networking disabled restored the
  archive with `--no-owner --no-acl --exit-on-error --single-transaction`.
  The container was removed after verification.
- Restored counts matched production: 38 SACR releases, 89 SACR artifacts,
  12 Blender artifacts, 58 renders, 10 rig interface artifacts, and 20 content
  documents. The JSONB digests of the three catalog views also matched the
  production read-only values. The restored database had no
  `schema_migrations` table, as expected.

The archive was rehashed after the restore test and the SHA-256 matched. This
is a verified recovery copy for the observed state. A second copy was placed
in the active Proton Drive sync folder under `SedaiaBackups/` with the same
filename and SHA-256. macOS File Provider reported `isUploaded = 1`,
`isUploading = 0`, `isSyncPaused = 0`, and no conflict for that file. The
configured Time Machine destination failed to mount, but Proton Drive provides
the independent retained copy.

An ongoing no-cost backup job was installed as the user LaunchAgent
`com.sedaia.database-backup`. It checks hourly and creates a new PostgreSQL 18
custom-format archive when the latest matching local and Proton copies are at
least 24 hours old. It verifies `pg_restore --list`, compares the local and
Proton SHA-256 hashes, and keeps the five newest archives on the Mac. Before
removing an older Mac archive, it confirms the matching Proton copy has the
same hash and File Provider reports it uploaded. Proton archives are not
deleted by this job. If verification fails, the older local archive is kept
and the job logs an error, so the cap can temporarily be exceeded.
The script is stored at `/Users/Sakura/Documents/SedaiaBackups/backup-to-proton.mjs`;
the LaunchAgent is at
`/Users/Sakura/Library/LaunchAgents/com.sedaia.database-backup.plist`.
Its first scheduled check exited 0 and skipped because the fresh test archive
already existed. That test archive, `sedaia-content-db-main-20261016T030622Z.dump`,
has SHA-256
`c207c8184db98dec1e363f98354152dddeb1b7c5bbe791e73fc383dc91ee6da0`.
It was copied to Proton Drive with a matching checksum, and File Provider reported
`isUploaded = 1`, `isUploading = 0`, `isSyncPaused = 0`, and no conflict.
The manual `--force` path was also exercised, producing
`sedaia-content-db-main-20261016T030819Z.dump` with SHA-256
`f5e7f91ba699ce2c5830f4055106c5080c15be259d0c4217f6ba035967621d7a`;
File Provider reported that copy uploaded without conflict.
Three further real backup runs exercised the five-copy boundary. The sixth
local archive caused only the oldest local `pre-migration` archive to be
removed. Five Mac archives remained; the original Proton copy still had
SHA-256 `3369283c50357f9a2d5db511449fd319a36ea7adf987765ab75d1f5b64b9c07e`
and File Provider reported it uploaded without conflict.

The schedule depends on the Mac being available, Docker running, the project
SSD containing `.env/neondb` being mounted, and Proton Drive syncing. Failures
are written to `backup-error.log` in the private backup folder; no external
alert is configured. Before a production baseline or migration, make and
restore-test a fresh backup immediately beforehand and confirm its separate
copy has uploaded. Production application still needs separate release
approval.
