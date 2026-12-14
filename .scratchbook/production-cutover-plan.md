# Production Cutover Plan

How the admin panel's database changes reach production (Neon) and the panel
goes live. Not started: the admin panel is finished first (decided
2026-12-13), and this plan runs once it is.

Written 2026-12-13, from a rehearsal on a fresh copy of production.

## Contents

1. [Decisions made](#decisions)
2. [Production today](#today)
3. [Rehearsal](#rehearsal)
4. [Before the cutover](#before)
5. [Cutover](#cutover)
6. [After the cutover](#after)

<a id="decisions"></a>

## 1. Decisions made

| Question         | Decision (2026-12-13)                                                                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Timing           | After the admin panel is done. Until then, work continues on the panel.                                                                                                                                                                                                                                      |
| `016` and `017`  | Kept as two files, not merged. One `migrate.mjs apply` applies both; each runs in its own transaction, and `016` stands alone if `017` fails. Merging would rename references in 12 files, change checksums (dev DB reset) and need a new rehearsal, for an all-or-nothing the backup branch already gives. |
| All-or-nothing   | A Neon backup branch of `main` taken just before applying. If anything goes wrong, restore `main` from it.                                                                                                                                                                                                  |
| Who applies      | The user applies migrations and seeds to Neon. Claude only reads production (read-only `neonctl` connections) and rehearses on `database/dev/prod_copy.py`.                                                                                                                                                |

<a id="today"></a>

## 2. Production today

Checked read-only on 2026-12-13.

- Neon project `sedaia-content-db`, one branch `main`, database `neondb`.
- Ledger: `001`–`015`, checksums identical to the repository's files.
  `016_admin_panel.sql` and `017_release_management.sql` are pending.
- The `sedaia_admin_api` role already exists (made in the Neon console), so
  `016` doesn't create it.
- Legacy tables the seeds read: 38 SACR releases, 90 SACR builds, 12 Blender
  Development artifacts, 58 renders.
- `project_sakura_rig_interface_artifacts` holds 10 rows (Sakura Rig Utilities
  V1.0.0–V3.1.0, V4.0.0-Alpha 1–3). `017` drops this table; nothing else
  keeps those rows.

<a id="rehearsal"></a>

## 3. Rehearsal

On 2026-12-13, against a fresh `prod_copy.py --replace` (127.0.0.1:5433):

1. `node database/migrate.mjs apply --approved apply`: `016` and `017`
   applied.
2. Renders seed from `python3 database/dev/creation_renders_seed.py -o FILE`:
   58 of 58 renders.
3. `database/dev/releases_seed.sql`, run twice: no errors.
4. `database/dev/releases_seed_check.sql`: no differences in releases,
   builds, Blender Development, release order or Rig UI versions. Latest:
   R7.4.1, B7.5.0, C7.2.0, B1.0.0-beta.3, C0.10.0-SNAPSHOT.
5. `migrate.mjs verify-catalog`: all 23 checks pass.

Result: 58 renders, 50 releases, 102 builds, 6 Rig UI versions (R7.2.0–R7.4.1
at 3.1.0, B7.5.0 at 4.0.0-alpha.1).

Rehearse again right before the cutover if any migration or seed has changed
since, or production has new legacy rows.

<a id="before"></a>

## 4. Before the cutover

- **Panel hosting on Cloudflare.** `apps/sedaia-admin` has no Wrangler config;
  its README and `vercel.json` still describe Vercel. The only item that needs
  code.
- **Worker secrets** (`wrangler secret put`): `COOKIE_SECRET`,
  `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
  `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_ORIGIN` (the panel's real
  origin), `CF_ZONE_ID`, `CF_CACHE_PURGE_TOKEN`.
- **Assets bucket.** Confirm `ASSETS_BUCKET` (`sedaia-web-platform-storage`)
  is the bucket behind `assets.sedaia-designs.org`.
- **Empty test file.** `packages/lib/src/lib/duration.test.ts` is 0 bytes and
  fails `@sedaia/lib:test` ("No test suite found"); fill it or delete it.
- **Admin README.** Its routes table lists only the render pages; add the
  release pages.
- **Session cleanup.** `apps/api-worker/src/v2/admin/index.ts` still has the
  TODO for a scheduled `deleteStaleSessions`.
- **Release management's open questions** (`release-management-plan.md` §13):
  the status label set, Latest by hand or automatic, license per release.

<a id="cutover"></a>

## 5. Cutover

1. **Back up.** Keep a copy of the Rig UI rows if wanted (§2), then make a
   Neon backup branch of `main`.
2. **Migrate.** `DATABASE_URL=<Neon direct URL> node database/migrate.mjs
   apply --approved apply` applies `016` then `017`.
3. **Seed.** Generate the renders seed fresh
   (`creation_renders_seed.py -o FILE`) and apply it, then
   `releases_seed.sql`, then run `releases_seed_check.sql` (every query empty
   except Latest per branch) and `migrate.mjs verify-catalog`.
4. **Deploy** the Worker (`npx nx run api-worker:deploy`, then the smoke
   check) and the panel.
5. **Try it live**: sign in, enroll a passkey; renders create → upload →
   publish → delete → restore; releases create a multi-build release →
   upload → publish → move Latest. Marketplace listings sync on the hourly
   cron (`listings/cron.ts`); the Rig UI listing shows in the catalog after
   its first sync.
6. If anything fails before the Worker is live, restore `main` from the
   backup branch.

<a id="after"></a>

## 6. After the cutover

- The checks in `Render Panel Issues.md` under "After the first deploy"
  (`CF-Cache-Status`, publish locks through Hyperdrive).
- Set Rig UI alphas 2 and 3 by hand on the 7.5+ releases that ship them.
  Production has no C7.5 or later release yet.
- Delete the backup branch once the panel has run cleanly for a while.
- Later, separately: the sites' move to `/v2` and the `/v1` cutover
  (`release-management-plan.md` §12, `Render Panel Issues.md`).
