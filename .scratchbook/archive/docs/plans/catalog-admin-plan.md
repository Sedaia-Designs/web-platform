# Catalog Admin Plan

Database editing for the published catalogs from `apps/sedaia-admin`, through
new `/v2/admin/catalog` routes on the Hono Worker (`apps/api-worker`). Files are
still uploaded to the CDN by hand. The panel records them in Neon after the
Worker confirms that each file exists and computes its size and hash.

Written 2026-11-23.

## Contents

1. [Scope](#scope)
2. [Decisions made](#decisions)
3. [Database access](#access)
4. [Schema changes](#schema)
5. [CDN verification](#verify)
6. [Routes](#routes)
7. [Per-catalog rules](#rules)
8. [Permissions, audit and caching](#guards)
9. [Build order](#order)
10. [Open questions](#open)

<a id="scope"></a>

## 1. Scope

| Catalog                           | Tables                            | CDN prefix (under `https://assets.sedaia-designs.org/`) | Public read                         |
| --------------------------------- | --------------------------------- | ------------------------------------------------------- | ----------------------------------- |
| **Renders**                       | `project_renders`                 | `creations/<year>/renders/<slug>/`                      | `/v1/creations/renders`             |
| **Rigs** (SACR)                   | `sacr_releases`, `sacr_artifacts` | `downloads/blender/sakura-character-rig/…`              | SACR download catalog and redirects |
| **Plugins** (Blender Development) | `blender_development_artifacts`   | `downloads/jetbrains/blender-pycharm/<branch>/<major>/` | Blender Development catalog         |

Out of scope for this stage:

- **App artifacts.** No table exists. Add one when there's a real app release
  to model.
- **Images.** They have no database rows. The CDN helpers in
  [CDN verification](#verify) are written so an image browser can reuse them
  later.
- **File uploads from the panel.** You still upload by hand. The
  [release publishing plan](release-publishing.md) covers presigned R2 uploads
  from CI for later.
- **Branch tables** (`sacr_branches`, `blender_development_branches`). They're
  fixed by CHECK constraints and change only through migrations.

<a id="decisions"></a>

## 2. Decisions made

| Question                       | Decision (2026-11-23)                                                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App artifacts                  | Later. There's no table to write to yet.                                                                                                                                                |
| Editing published rows         | Full CRUD: create, edit any field, delete. Edits to identity fields (paths, hashes) and every delete need extra confirmation. See [Permissions](#guards).                               |
| CDN check before insert        | Yes. The Worker reads the object, computes its byte count and full-file SHA-256, and refuses the write when the object is missing or doesn't match what the form expected.              |
| Who supplies `sha256` and size | The Worker computes them from the object. The panel may also hash the local file in the browser (it never uploads it) and send that as `expectedSha256`, to confirm it's the same file. |
| Public cache after a write     | Always purge. Every successful write purges the affected public catalog responses. See [Public caching](#cache).                                                                        |
| The proof render's base path   | A data mistake. It moves to `/2026/renders/sherese-camping-with-friends/` later; until then the stricter path constraint is added `NOT VALID`.                                          |
| R2 bucket                      | `sedaia-web-platform-storage`, bound to the Worker as `ASSETS_BUCKET`.                                                                                                                  |
| SACR channels                  | Three: Release (`R`, branch `release`), Beta/Release Candidate (`B`, branch `beta`), Alpha/Canary (`C`, branch `canary`). See [Rigs](#sacr).                                            |

<a id="access"></a>

## 3. Database access

The admin routes connect through the `HYPERDRIVE_ADMIN` binding
(`useAdminDatabase`). The binding exists (Hyperdrive config `sedaia-neon-admin`),
but there's no dedicated Postgres role behind it yet; it most likely connects
as the Neon owner role, which can do anything. Give it its own least-privilege
role instead:

1. **Create the role in the Neon console** (Roles → New role) as
   `sedaia_admin_api`. Neon generates the password, so it never appears in a
   migration or in the repository.
2. **Apply `020_admin_api_role.sql`**, which grants only what the admin routes
   use:

    ```sql
    -- The admin schema: sign-in, sessions, audit log.
    GRANT USAGE ON SCHEMA admin TO sedaia_admin_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA admin TO sedaia_admin_api;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA admin TO sedaia_admin_api;
    REVOKE UPDATE, DELETE ON admin.audit_log FROM sedaia_admin_api;  -- append-only
    ALTER DEFAULT PRIVILEGES IN SCHEMA admin
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sedaia_admin_api;

    -- The catalogs.
    GRANT USAGE ON SCHEMA public TO sedaia_admin_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
        project_renders, sacr_releases, sacr_artifacts, blender_development_artifacts
        TO sedaia_admin_api;
    GRANT SELECT ON sacr_branches, blender_development_branches,
        render_catalog, sacr_download_catalog, blender_development_download_catalog
        TO sedaia_admin_api;
    ```

3. **Point the Hyperdrive config at the new role**:
   `npx wrangler hyperdrive update c355e729e6374f0ca5d25020ad8a19ef` with the
   new role's connection string (check `--help` for the exact flags first). The
   binding ID doesn't change, so `wrangler.jsonc` stays as it is.
4. **Run the admin route tests and sign in once** to confirm the role has
   everything it needs before relying on it. A missing grant shows up as
   `permission denied for table …`.

Future migrations that add admin tables must grant on them too; `ALTER DEFAULT
PRIVILEGES IN SCHEMA admin … GRANT … TO sedaia_admin_api` in `020` covers
tables created later by the same owner. Local dev keeps using its own
connection from `.env`. The public `HYPERDRIVE` binding stays read-only. Keep the catalog SQL helpers in a
new `v2/admin/catalog/sql.ts`, next to the routes, and out of the auth-focused
`lib/sql.ts`.

<a id="schema"></a>

## 4. Schema changes

One migration, `021_catalog_admin.sql`:

- **Row versions for safe edits.** Add `updated_at timestamptz NOT NULL DEFAULT now()`
  to `project_renders`, `sacr_releases`, `sacr_artifacts` and
  `blender_development_artifacts`. Every `PATCH` and `DELETE` sends the
  `updated_at` it last read, and the SQL adds `AND updated_at = $n`. Zero rows
  updated means someone else changed the row: answer `409`. You're the only
  user for now, but two open tabs can collide too.
- **Render base path.** Tighten `project_renders_base_path_format` for new rows
  to `^/[0-9]{4}/renders/<slug>/$`, matching `render-catalog.md`. The proof row
  from `009` (`/2026/sherese-camping-with-friends/`) is missing its `renders/`
  segment and will move later, so add the constraint `NOT VALID`: Postgres then
  enforces it for new and updated rows only. After the move,
  `ALTER TABLE project_renders VALIDATE CONSTRAINT …` makes it apply to every
  row. The move itself can be done from the panel, since editing a render's
  path is supported (see [Renders](#rules)).
- **Display order.** `sacr_releases`, `sacr_artifacts` and
  `blender_development_artifacts` have `UNIQUE (…, display_order)`, with `0` as
  the newest release. Inserting a new newest release means shifting every
  other row by one. Make those unique constraints `DEFERRABLE INITIALLY IMMEDIATE`
  so a transaction can `SET CONSTRAINTS … DEFERRED`, shift the rows and insert
  the new one.

No new tables. The audit log already records who changed what (see
[Permissions](#guards)).

<a id="verify"></a>

## 5. CDN verification

A helper in `v2/admin/catalog/cdn.ts`:

```ts
inspectObject(c, key: string): Promise<{ sizeBytes: number; sha256: string; contentType: string | null } | null>
```

- **Read through an R2 binding, not the public URL.** The public CDN can serve
  a cached 404 or an old copy. An R2 binding reads the object directly:
  `head()` for existence and size, then `get()` for the body. The code only
  ever calls `head()`, `get()` and `list()` on it.

    ```jsonc
    "r2_buckets": [
        // Read by the admin catalog routes to verify files uploaded by hand.
        { "binding": "ASSETS_BUCKET", "bucket_name": "sedaia-web-platform-storage" },
    ],
    ```

    The object key is the CDN path without the origin: `creations/2026/renders/…`
    or `downloads/blender/sakura-character-rig/…`.

- **Hash as a stream.** Pipe the body through `crypto.DigestStream('SHA-256')`,
  which runs natively in the Workers runtime. A rig `.blend` file never has to
  fit in the 128 MB memory limit. CPU time isn't a problem on the Paid plan.
- **Reject keys outside the catalog's prefix** before reading anything, and
  never accept `..`, a leading `/` or a query string. The server builds the key
  from validated fields wherever it can (see [Per-catalog rules](#rules)).
- **Results:** a missing object returns `422 object_missing`. A mismatch with
  `expectedSha256` returns `422 hash_mismatch` and shows both hashes. An
  object of 0 bytes returns `422 object_empty`.

The later image helpers (list a prefix, build a URL, check that an image
exists) go in the same file.

<a id="routes"></a>

## 6. Routes

Every route sits under `/v2/admin/catalog` and requires `requireSession()`. Use
`@hono/zod-openapi` schemas, as in `/v1`, with request bodies validated before
any database call and a small body limit (32 KB covers a long changelog).

| Method   | Path                                               | Does                                                               |
| -------- | -------------------------------------------------- | ------------------------------------------------------------------ |
| `GET`    | `/renders`                                         | Every render row with `updatedAt`, newest first                    |
| `POST`   | `/renders/inspect`                                 | Dry run: derive paths, check all three files, return hash and size |
| `POST`   | `/renders`                                         | Create a render                                                    |
| `PATCH`  | `/renders/{year}/{slug}`                           | Edit a render                                                      |
| `DELETE` | `/renders/{year}/{slug}`                           | Delete a render row (the files stay on the CDN)                    |
| `GET`    | `/sacr`                                            | Releases with their builds, by branch                              |
| `POST`   | `/sacr/releases`                                   | Create a release, optionally with its builds, in one transaction   |
| `PATCH`  | `/sacr/releases/{branch}/{version}`                | Edit release fields                                                |
| `DELETE` | `/sacr/releases/{branch}/{version}`                | Delete a release and its builds                                    |
| `POST`   | `/sacr/releases/{branch}/{version}/builds`         | Add a build                                                        |
| `PATCH`  | `/sacr/releases/{branch}/{version}/builds/{build}` | Edit a build                                                       |
| `DELETE` | `/sacr/releases/{branch}/{version}/builds/{build}` | Delete a build                                                     |
| `GET`    | `/blender-development`                             | Artifacts by branch and major                                      |
| `POST`   | `/blender-development`                             | Create an artifact                                                 |
| `PATCH`  | `/blender-development/{branch}/{version}`          | Edit an artifact                                                   |
| `DELETE` | `/blender-development/{branch}/{version}`          | Delete an artifact row                                             |

Every write runs in one transaction and answers with the row as stored, so the
panel never has to guess the result. The `inspect` dry run for renders lets the
form show the derived paths, the hash and any slug collision before you save.
SACR and Blender Development can add the same dry run if they need it.

Error codes, in the same `{ code, message }` shape as the auth routes:
`invalid_request` (400), `object_missing` / `object_empty` / `hash_mismatch`
(422), `conflict` for a duplicate key or path (409), `stale_row` for a failed
`updated_at` check (409), `not_found` (404).

<a id="rules"></a>

## 7. Per-catalog rules

### Renders

The form takes the **slug, display name, publish date, original file
extension, description and tags**. The server derives the rest:

- `base_path` = `/<year of publish_date>/renders/<slug>/`
- `original_image` = `<slug>.<ext>`
- `content_hash` from the CDN object `creations<base_path><original_image>`
- `upload_timestamp` = now, truncated to the minute. It's editable later.
- Also check that `preview.webp` and `thumbnail.webp` exist. Their hashes are
  not stored.
- Normalize tags: trim, lowercase, drop duplicates, keep the order entered.
  Keep description line breaks as they are.
- **Collision:** if the base path is taken, answer `409` with a suggested slug
  carrying the shortest hash prefix that's free, following
  `render-catalog.md`. Never rename on your own; the files on the CDN have to
  move first.
- **Editing the slug or publish year** moves the render to a new base path,
  which breaks its public URLs. The panel asks for confirmation, and the server
  verifies the files at the new path before it commits.

<a id="sacr"></a>

### Rigs (SACR)

Three channels, each a branch with a one-letter version prefix:

| Channel                | `branch_key` | Prefix | Version  | Build keys in use          |
| ---------------------- | ------------ | ------ | -------- | -------------------------- |
| Release                | `release`    | `R`    | `R7.4.1` | `Pack`, `Standard`, `Lite` |
| Beta/Release Candidate | `beta`       | `B`    | `B7.5.0` | `RC1`…, `B01`…             |
| Alpha/Canary           | `canary`     | `C`    | `C5.2.0` | `C00`…, `C01-Development`  |

- Release fields: `branch_key`, `version`, `release_date`, `blender_version` +
  `blender_version_basis` (both or neither), `changelog_ref`, and `changelog`
  as an object of section name → Markdown text. `product_name` keeps its
  default.
- **Version** must match `^[RBC][0-9]+\.[0-9]+\.[0-9]+$`, and its prefix must
  match the branch (`R` ↔ `release`, `B` ↔ `beta`, `C` ↔ `canary`). Add the
  same rule as a CHECK in `021` so the database refuses a mismatch too.
- Build fields: `build_key`, `label`, `notes`, `file_name`. The server builds
  `cdn_path` from the version, matching every existing row:
  `blender/sakura-character-rig/<branch>/<prefix><major>/<x.y.z>/<file_name>`,
  for example `beta/B7/7.5.0/`. It computes `size_bytes` and `sha256`.
- **File names.** Up to B7.5.0 RC3 they are
  `SACR.<version>-<build_key>.zip` (for example `SACR.B7.5.0-RC3.zip`). From
  B7.5.0 RC4 on they are bare `.blend` files named
  `SACR.<version>_<build_key>.blend`. The form suggests the `.blend` name from
  the version and build key, and the server accepts either pattern as long as
  the version and build key in the name match the fields.
- A new release goes to `display_order = 0` and shifts the rest of its branch
  down by one. A new build takes the next `display_order` within its release.
  The view orders builds Pack, Standard, Lite, then the rest.
- Deleting a release deletes its builds in the same transaction.

### Plugins (Blender Development)

- Fields: `branch_key`, `version`, `release_date`, `notes`, `license_name`,
  `file_name`. Derive `major_key` from the branch and version (`B`/`C` + major
  number), so it can't disagree with the CHECK constraint.
- `cdn_path` = `jetbrains/blender-pycharm/<branch>/<major>/<file_name>`.
  `size_bytes` and `sha256` come from the object.
- `size_label` is a legacy display string. Generate it from `size_bytes`
  (for example `12.4 MB`) on every write, so the two never disagree.
- New artifacts go to `display_order = 0` within their branch and major, with
  the rest shifted, as for SACR.

<a id="guards"></a>

## 8. Permissions, audit and caching

**Roles.** The catalogs belong to the whole platform, not to one user's space,
so treat writes like other platform actions:

| Action                                              | Guard                                                           |
| --------------------------------------------------- | --------------------------------------------------------------- |
| Read (`GET`, `inspect`)                             | `requireSession()`                                              |
| Create, or edit metadata (text, dates, tags, notes) | `requireRole('sudoer')`                                         |
| Edit identity fields (slug, year, file name, path)  | `requireRole('sudoer')` + `requireDangerConfirmed()`            |
| Delete                                              | `requireRole('sudoer')` + `requireElevated()` (passkey step-up) |

**Audit.** Write an `admin.audit_log` row for every write, success or failure,
with actions `catalog.render.create`, `catalog.render.update`,
`catalog.render.delete`, `catalog.sacr_release.*`, `catalog.sacr_build.*` and
`catalog.blender_artifact.*`. `details` holds the row's key and, for updates,
the changed fields with their old and new values. A delete stores the whole
deleted row, so it can be restored from the log.

<a id="cache"></a>

**Public caching.** `/v1` catalog responses carry `CDN-Cache-Control` with a
5-minute `max-age` and a 24-hour `stale-while-revalidate`, so without a purge a
change could stay hidden for a day. Every successful write purges the cache:

- **Tag the public responses.** `publicCacheHeaders()` takes a `tag` option and
  sets `Cache-Tag`: `catalog-renders`, `catalog-sacr` or
  `catalog-blender-development` on the matching `/v1` routes. One tag covers
  every URL of a catalog, including `/renders/latest/{n}` for any `n` and the
  download redirects.
- **Purge by tag after the transaction commits**, through
  `POST /client/v4/zones/{zone_id}/purge_cache` with `{ "tags": [...] }`. It
  needs a Cloudflare API token limited to **Zone → Cache Purge** on the
  `sedaia-designs.org` zone, stored as the Worker secret `CF_CACHE_PURGE_TOKEN`
  (`wrangler secret put`), and the zone ID as a `var`.
- **A failed purge doesn't undo the write.** The row is already committed.
  The route answers `200` with `cachePurged: false`, writes a `failure` audit
  entry for `catalog.cache.purge`, and the panel shows a warning with a
  "Purge again" button (`POST /v2/admin/catalog/purge` with the tag).
- **Check what actually caches the Worker's responses.** A Worker's own
  response isn't stored in Cloudflare's zone cache unless something in front of
  it caches, so confirm with `curl -I` (the `CF-Cache-Status` header) after
  deploying. If nothing caches at the edge, the purge is harmless, and the
  browser's 60-second `max-age` is the only remaining delay.

**Deleted rows, kept files.** Deleting a row never deletes the CDN file.
Renders are documented as immutable at their URL, and download links may be
shared elsewhere. Cleaning up R2 stays manual.

<a id="order"></a>

## 9. Build order

Each step is testable with Vitest and with curl against `npx nx dev api-worker`.
Progress is marked on each step.

1. **Admin database role**: you create `sedaia_admin_api` in Neon, apply `020`,
   and point `HYPERDRIVE_ADMIN` at it. Confirm the existing admin routes still
   work. **Migration done (2026-11-25).** It creates a login-less placeholder
   role where `sedaia_admin_api` doesn't exist, so local databases migrate too.
   Still to do in Neon: create the role, apply `020`, update Hyperdrive.
2. **Migration `021`** (`updated_at`, deferrable order constraints, the
   `NOT VALID` render path constraint, the SACR version prefix check). You apply
   it to Neon yourself. **Migration done (2026-11-25)** and rehearsed on a
   throwaway local database. It also adds a trigger that sets `updated_at` on
   every update. Not yet applied to Neon.
3. **R2 binding, `inspectObject` and the cache purge helper**, with tests for
   missing, empty, mismatched and out-of-prefix keys, streaming a large object,
   and a failed purge. **Not started.**
4. **Renders**: Zod schemas, SQL helpers, the five routes, audit entries and
   the purge. Tests: path derivation, tag normalization, collision suggestion,
   stale `updated_at`, role guards, and a delete without elevation refused.
   **Not started.**
5. **Admin panel renders page**: list, create form with a browser-side
   SHA-256 of the local file, edit dialog, delete with the passkey step-up.
   Move the proof render into `renders/` with it, then validate the constraint.
   **Not started.**
6. **Blender Development**, then **SACR**, in the same pattern. SACR comes
   last because of its release/build nesting and order shifting. **Superseded
   (2026-12-05)** by the [release management plan](../../../release-management-plan.md).

<a id="open"></a>

## 10. Open questions

None. The role, bucket, render path, cache policy and SACR version format were
settled on 2026-11-23 (see [Decisions made](#decisions)).
