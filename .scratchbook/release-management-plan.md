# Release Management Plan

Artifact and version management for downloadable projects (Sakura Character
Rig, Blender Development, and future apps) from `../apps/sedaia-admin`, through
new `/v2/admin/releases` routes on the Hono Worker (`apps/api-worker`). The
panel creates releases, writes their changelogs in Markdown, uploads one or
more build files per version, sets status labels, and publishes, following the
same draft → staging → publish → soft-delete lifecycle as the render editor.

Written 2026-12-05.

This plan supersedes, for SACR and Blender Development:

- [Catalog admin plan](archive/docs/plans/catalog-admin-plan.md) §7 "Rigs" and "Plugins" and
  build step 6, which edited the legacy tables in place and never started.
- The API half of the [release publishing plan](archive/docs/plans/release-publishing.md), which
  targets the retired Ktor service. CI publishing comes back as a
  [later phase](#later) on top of this plan's publish service.

## Contents

1. [Decisions made](#decisions)
2. [Concepts](#concepts)
3. [Schema](#schema)
4. [Files: staging, CDN layout and uploads](#files)
5. [Lifecycle](#lifecycle)
6. [Admin routes](#routes)
7. [Public routes and the legacy catalogs](#public)
8. [Markdown](#markdown)
9. [Admin panel](#panel)
10. [Permissions, audit and caching](#guards)
11. [Build order](#order)
12. [Later](#later)
13. [Open questions](#open)

<a id="decisions"></a>

## 1. Decisions made

| Question         | Decision (2026-12-05)                                                                                                                                                                                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storage          | New generic tables, modelled on Blender Development's branch → major → version shape, with SACR-style multiple build files per version. A project is either single-build (one bundle per version, like Blender Development) or multi-build (SACR, multiplatform apps).     |
| Version tags     | These are **build labels**: each build in a version has a key and a display label (`RC1`, `Pack`, `Lite`, `Windows-x64`).                                                                                                                                                  |
| Status labels    | Added, in their own table, with unique indexes so an exclusive label (such as Latest) sits on only one release per branch at a time.                                                                                                                                       |
| Git tags         | No column. Assembled from the project's tag format and the version, and linked to the project's repository.                                                                                                                                                                |
| Version, channel | Existing concepts with their own columns: `branch_key` (the channel) and `version`.                                                                                                                                                                                        |
| `changelog_ref`  | Not carried over (2026-12-12). Nothing reads it beyond passing it through `/v1`.                                                                                                                                                                                           |
| Changelog        | One Markdown document per release (2026-12-12, replacing per-section editors), so the panel and CI workflows send the same text: a workflow passes its `CHANGELOG.md` block as-is. Its highest-level headings are the sections. A separate free-form **notes** area stays. |

<a id="concepts"></a>

## 2. Concepts

| Term             | Meaning                                                                 | SACR example                            | Blender Development example   |
| ---------------- | ----------------------------------------------------------------------- | --------------------------------------- | ----------------------------- |
| **Project**      | A downloadable product with its own CDN folder                          | Sakura Character Rig                    | Blender Development (PyCharm) |
| **Branch**       | A release channel with a one-letter prefix                              | `release` (R), `beta` (B), `canary` (C) | `beta` (B), `canary` (C)      |
| **Major**        | Prefix + first version number, derived, never entered                   | `R7`                                    | `B1`                          |
| **Release**      | One version on one branch, with changelog, notes and labels             | `7.4.1` on `release`, shown as `R7.4.1` | `1.0.0-beta.3` on `beta`      |
| **Build**        | One downloadable file in a release, with a key and label (version tags) | `Pack`, `Standard`, `Lite`, `RC4`       | the one bundle                |
| **Status label** | A badge on a release                                                    | Latest, LTS                             | Latest, Deprecated            |
| **Git tag**      | Derived from the project's tag format                                   | `v7.4.1`                                | `v1.0.0-beta.3`               |

**Versions are stored without their branch prefix**, as Blender Development
does today: SACR's `R7.4.1` becomes branch `release`, version `7.4.1`. The
prefix is added back for display, the major and the legacy views. The same
number can exist on two branches (`B7.0.0` and `R7.0.0`).

<a id="schema"></a>

## 3. Schema

One migration, `017_release_management.sql`, in the public schema beside the
legacy tables, which `/v1` keeps reading until the [cutover](#public).
Projects, releases and builds get `updated_at` with the existing
`set_updated_at()` trigger, for the same optimistic locking as renders (a
failed purge doesn't bump it). Branches are saved with their project.

### Projects and branches

```sql
CREATE TABLE release_projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name TEXT NOT NULL,
    -- Under downloads/, e.g. 'blender/sakura-character-rig/'. Locked once a release is published.
    cdn_prefix TEXT NOT NULL UNIQUE CHECK (cdn_prefix ~ '^([a-z0-9]+(-[a-z0-9]+)*/)+$'),
    multi_build BOOLEAN NOT NULL,          -- false: exactly one build per release
    version_folders BOOLEAN NOT NULL,      -- SACR: .../R7/7.4.1/<file>; Blender Dev: .../B1/<file>
    target_software TEXT,                  -- 'Blender', 'JetBrains IDEs'; labels the requires field
    repository_url TEXT,                   -- for git tag links
    git_tag_format TEXT NOT NULL DEFAULT 'v{version}',  -- tokens: {version} {prefix} {branch}
    file_name_template TEXT,               -- a suggestion only, e.g. 'SACR.{prefix}{version}_{build}.blend'
    changelog_presets TEXT[] NOT NULL DEFAULT '{}',     -- suggested changelog headings
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE release_branches (
    project_id UUID NOT NULL REFERENCES release_projects (id),
    branch_key TEXT NOT NULL CHECK (branch_key ~ '^[a-z]+$'),
    prefix CHAR(1) NOT NULL CHECK (prefix ~ '^[A-Z]$'),
    description TEXT NOT NULL,
    display_order SMALLINT NOT NULL,
    PRIMARY KEY (project_id, branch_key),
    UNIQUE (project_id, prefix),
    UNIQUE (project_id, display_order) DEFERRABLE INITIALLY IMMEDIATE
);
```

The migration inserts SACR and Blender Development with their branches, so
nothing has to be set up by hand before the first release.

### Releases

```sql
CREATE TABLE releases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL,
    branch_key TEXT NOT NULL,
    version TEXT NOT NULL
        CHECK (version ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'),
    major INTEGER GENERATED ALWAYS AS (split_part(version, '.', 1)::INTEGER) STORED,
    -- Semver precedence as a sortable string (see below).
    version_sort TEXT COLLATE "C" GENERATED ALWAYS AS (release_version_sort(version)) STORED,
    product_name TEXT,                     -- null: the project's name (legacy 'Sakura Advanced Minecraft Rig')
    publish_date DATE,                     -- null: draft; future: scheduled
    undated BOOLEAN NOT NULL DEFAULT FALSE, -- published, but the real date is unknown
    requires_version TEXT,                 -- e.g. Blender '5.0'
    requires_version_basis TEXT CHECK (requires_version_basis IN ('stated', 'current at release')),
    license_name TEXT,
    changelog_md TEXT NOT NULL DEFAULT '', -- the changelog document
    notes_md TEXT NOT NULL DEFAULT '',     -- the free-form notes area
    hidden BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delete_after TIMESTAMPTZ,
    purge_failed_at TIMESTAMPTZ,
    FOREIGN KEY (project_id, branch_key) REFERENCES release_branches (project_id, branch_key),
    UNIQUE (project_id, branch_key, version),
    UNIQUE (id, project_id, branch_key),   -- target for the status labels' composite key
    CHECK ((requires_version IS NULL) = (requires_version_basis IS NULL))
);
CREATE INDEX releases_order_idx ON releases (project_id, branch_key, version_sort DESC);
CREATE INDEX releases_delete_after_idx ON releases (delete_after) WHERE delete_after IS NOT NULL;
```

**Ordering replaces `display_order`.** Releases sort by version precedence
instead of a hand-maintained position, so nothing shifts when one is inserted.
`version_sort` prefixes each number with its length and orders a prerelease
below its release, comparing numeric prerelease parts as numbers (`beta.10`
after `beta.9`), as semver specifies. It's a generated column from one SQL
function, `release_version_sort`, so nothing that writes a release can forget
or disagree with it; the `"C"` collation keeps its punctuation significant. The legacy SACR order already matches version
order, except that `R6.1.0` (released after `R7.0.0`) stays below it, which is
what version order gives too.

**Undated releases.** 16 legacy SACR releases (most betas and canaries, R4.1.2,
R1.1.0) are public but have no date. `undated` keeps them public: their
`publish_date` is a placeholder (the project's earliest known date) and the
catalog shows no date, as `/v1` does. Setting a real date clears it.

### Builds

```sql
CREATE TABLE release_builds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    release_id UUID NOT NULL REFERENCES releases (id) ON DELETE CASCADE,
    build_key TEXT NOT NULL CHECK (build_key ~ '^[A-Za-z0-9][A-Za-z0-9._-]*$'),
    label TEXT NOT NULL,
    notes TEXT,
    file_name TEXT NOT NULL CHECK (file_name ~ '^[A-Za-z0-9][A-Za-z0-9._+-]*$' AND file_name !~ '\.\.'),
    size_bytes BIGINT CHECK (size_bytes > 0),        -- null until the upload is verified
    sha256 CHAR(64) CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    content_type TEXT,
    uploaded_at TIMESTAMPTZ,
    cdn_path TEXT UNIQUE,                            -- null until published
    published_at TIMESTAMPTZ,
    display_order INTEGER NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delete_after TIMESTAMPTZ,
    purge_failed_at TIMESTAMPTZ,
    UNIQUE (release_id, build_key),
    UNIQUE (release_id, file_name),
    UNIQUE (release_id, display_order) DEFERRABLE INITIALLY IMMEDIATE,
    CHECK ((size_bytes IS NULL) = (sha256 IS NULL) AND (sha256 IS NULL) = (uploaded_at IS NULL)),
    CHECK (published_at IS NULL OR (cdn_path IS NOT NULL AND sha256 IS NOT NULL))
);
```

- **Single-build projects** hold one build per release. A constraint trigger
  refuses a second build when the project's `multi_build` is false; the API
  checks first so the panel gets a clear `409`. The panel hides the build key
  for them and uses `bundle`.
- **Build display order** is explicit, unlike releases: Pack, Standard, Lite is
  a choice, not a sort. The legacy view's Pack/Standard/Lite ordering becomes
  the order the seed script writes.

### Changelog

A release's changelog is one Markdown document, `changelog_md`, whether it was
written in the editor or sent by a CI workflow. Its sections are its
highest-level headings: `## Added`, or `### Added` when the text is a block cut
from a Keep a Changelog file. Text before the first heading is an
introduction. One function in `@sedaia/lib`, `changelogSections(source)`,
splits it where structure is needed (the `/v1` object at cutover, the seed
script's comparison); everything else stores and renders the text as written.
Section titles needn't be unique, but the `/v1` object joins repeated ones.

### Status labels

```sql
CREATE TABLE release_status_labels (
    release_id UUID NOT NULL,
    project_id UUID NOT NULL,
    branch_key TEXT NOT NULL,
    label TEXT NOT NULL CHECK (label IN ('latest', 'recommended', 'lts', 'deprecated')),
    set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    set_by UUID REFERENCES admin.users (id) ON DELETE SET NULL,
    PRIMARY KEY (release_id, label),
    FOREIGN KEY (release_id, project_id, branch_key)
        REFERENCES releases (id, project_id, branch_key) ON DELETE CASCADE
);
-- Exclusive labels.
CREATE UNIQUE INDEX release_status_latest ON release_status_labels (project_id, branch_key, label)
    WHERE label = 'latest';
CREATE UNIQUE INDEX release_status_recommended ON release_status_labels (project_id, label)
    WHERE label = 'recommended';
```

The composite foreign key copies the release's project and branch into the
label row, so the partial unique indexes can enforce exclusivity while the
values can't disagree with the release. Setting an exclusive label deletes it
from its current holder and inserts it on the new release in one transaction.
The API also refuses `latest` together with `deprecated`, and any label on a
draft.

| Label       | Exclusive within | Meaning                                       |
| ----------- | ---------------- | --------------------------------------------- |
| Latest      | branch           | The release the "latest" routes and badge use |
| Recommended | project          | The one to suggest across all channels        |
| LTS         | –                | Long-term support                             |
| Deprecated  | –                | Still downloadable, but discouraged           |

### Grants

`sedaia_admin_api` gets `SELECT, INSERT, UPDATE, DELETE` on the five tables,
and `SELECT` on the new view (below). The `set_by` foreign key to `admin.users`
needs no extra grant. The public `HYPERDRIVE` binding connects as the database
owner, as for the legacy catalogs, so it needs no grant.

<a id="files"></a>

## 4. Files: staging, CDN layout and uploads

**Staging.** An unpublished build's file waits at
`staging/releases/<build id>/<file_name>`, as an unpublished render's does, so
a draft can change its version or branch without moving files.

**CDN layout.** On publish the file is copied to a path the server derives,
which matches every existing row:

```
downloads/<cdn_prefix><branch>/<prefix><major>/[<version>/]<file_name>
```

- SACR (`version_folders = true`):
  `downloads/blender/sakura-character-rig/beta/B7/7.5.0/SACR.B7.5.0_RC4.blend`
- Blender Development (`version_folders = false`):
  `downloads/jetbrains/blender-pycharm/beta/B1/<file_name>`

`cdn_path` stores the path without `downloads/`, as the legacy tables do. The
publish refuses (`409 object_exists`) when an object is already at the
target: a published download is never overwritten, because its hash and URL
may be shared.

**Uploads.** Through the storage panel's presigned flow
(`src/v2/admin/storage/create.ts`), not streamed through the Worker like
renders, so a large `.blend` or app installer isn't bound by the request body
limit or the 128 MB memory limit:

1. `POST /releases/{id}/builds/{buildId}/upload` with `{ size, contentType,
sha256 }`. The browser hashes the file first, in a Web Worker with an
   incremental SHA-256 (the variant worker is the pattern), so a large file
   never has to be in memory at once. The API answers a presigned `PUT` URL for
   the staging key only, with a short expiry, and records an
   `admin.storage_uploads` row so the existing cleanup cron removes abandoned
   objects.
2. The browser `PUT`s the file with a byte progress bar.
3. `POST …/upload/finish`: the Worker `head()`s the object for its size, then
   streams it through `crypto.DigestStream('SHA-256')`. It answers
   `422 object_missing`, `422 size_mismatch` or `422 hash_mismatch` (both
   hashes shown, staging object deleted) or stores `size_bytes`, `sha256`,
   `content_type` and `uploaded_at` on the build.

Replacing a draft build's file repeats the flow and deletes the old staging
object. A published build's file can't be replaced; add a new build or delete
it.

The existing artifacts are at most about 5 MB, so the presigned flow is chosen
for headroom (uncompressed `.blend` files, app installers), not current need.
It needs the storage secrets (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
`R2_ACCOUNT_ID`) and the bucket's CORS rule, which the storage panel already
requires.

<a id="lifecycle"></a>

## 5. Lifecycle

| State                      | Is                                                        | Can change                                                                  |
| -------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Draft**                  | `publish_date` null; builds in staging                    | Everything                                                                  |
| **Scheduled**              | `publish_date` in the future; files copied to the CDN     | Changelog, notes, labels, build labels/notes, requires, license; unschedule |
| **Published**              | `publish_date` reached                                    | Same as scheduled, plus hide/unhide and adding builds                       |
| **Hidden**                 | Published with `hidden = true`; out of the public catalog | Same as published                                                           |
| **Scheduled for deletion** | `delete_after` set; out of the public catalog             | Restore, delete now                                                         |

**Locked after publish:** branch, version, and each published build's key,
file name and file. These form the download URL and hash, which may already be
shared.

**Publishing a release** (today or a scheduled date; saving never publishes):

1. Refuse `409` unless the release has at least one build and every build has
   a verified upload, so nothing is stranded in staging.
2. Take the same per-UUID advisory lock as the render publish (and one per
   target path), then copy each build from staging to its CDN path. Refuse if
   any target exists.
3. If a copy fails, remove the copies already made, audit `r2_error` and answer
   `502`, as renders do.
4. In one transaction set `publish_date`, each build's `cdn_path` and
   `published_at`, and any labels chosen in the publish dialog. Then delete the
   staging objects (a failure there is logged, not a failed publish) and purge
   the cache.

**Adding a build to a published release** (the beta RC flow: `B7.5.0` gets
`RC1`, then `RC2`…): the new build is a draft inside a live release, with its
own **Publish build** action that runs steps 1–4 for that build only.

**Unscheduling** moves a scheduled release's files back to staging and makes it
a draft again, as for renders. A live release has no unpublish; hide it or
delete it.

**Deleting** mirrors renders: `delete_after` is set a day out for a draft and
7 days out once published (`RELEASE_DELETE_GRACE`). Restore clears it. "Delete
now" needs danger confirmation and the typed version. The existing hourly cron
(`src/v2/admin/renders/cleanup.ts`, generalized into a shared purge runner)
removes each due release's staging and CDN files, then its row, and tries
never-failed releases before failing ones (`purge_failed_at`). Deleting a
single build works the same way: immediate for a draft build, with a grace
period once published. A release can't lose its last published build this way;
delete the release instead.

<a id="routes"></a>

## 6. Admin routes

Under `/v2/admin/releases`, all behind `requireSession()`, request bodies
validated with Zod before any database call, a 64 KB body limit (long
changelogs), and the `{ code, message }` error shape.

| Method   | Path                                   | Does                                                                     |
| -------- | -------------------------------------- | ------------------------------------------------------------------------ |
| `GET`    | `/projects`                            | Projects with branches, per-branch latest, draft and scheduled counts    |
| `POST`   | `/projects`                            | Create a project with its branches                                       |
| `PATCH`  | `/projects/{slug}`                     | Edit a project (`cdn_prefix` and branch prefixes locked once published)  |
| `GET`    | `/projects/{slug}/releases`            | A project's releases with state, labels and build summaries              |
| `POST`   | `/projects/{slug}/releases`            | Create a draft release, with changelog and builds (no files)             |
| `GET`    | `/{id}`                                | One release: fields, changelog, notes, labels, builds, git tag           |
| `PATCH`  | `/{id}`                                | Edit fields, changelog and notes (`updatedAt` checked)                   |
| `PUT`    | `/{id}/labels`                         | Set the release's labels, moving exclusive ones                          |
| `POST`   | `/{id}/publish`                        | Publish now or schedule `{ date, labels }`                               |
| `POST`   | `/{id}/unschedule`                     | Back to draft                                                            |
| `DELETE` | `/{id}`                                | Schedule deletion, or delete now when already scheduled                  |
| `POST`   | `/{id}/restore`                        | Clear `delete_after`                                                     |
| `POST`   | `/{id}/builds`                         | Add a build (refused for a single-build project that has one)            |
| `PATCH`  | `/{id}/builds/{buildId}`               | Edit key/label/notes/file name (key and file name locked once published) |
| `PUT`    | `/{id}/builds/order`                   | Reorder builds                                                           |
| `POST`   | `/{id}/builds/{buildId}/upload`        | Start a presigned upload                                                 |
| `POST`   | `/{id}/builds/{buildId}/upload/finish` | Verify size and hash, record the file                                    |
| `GET`    | `/{id}/builds/{buildId}/file`          | Download a staged file, for checking a draft                             |
| `POST`   | `/{id}/builds/{buildId}/publish`       | Publish one draft build inside a live release                            |
| `DELETE` | `/{id}/builds/{buildId}`               | Delete a draft build now, or schedule a published one                    |
| `POST`   | `/{id}/builds/{buildId}/restore`       | Restore a build scheduled for deletion                                   |

Every write answers the release as stored. Error codes: `invalid_request`
(400), `not_found` (404), `stale_row` and `conflict` (409, duplicate version,
build key, file name or CDN object), `not_publishable` (409, missing uploads),
`object_missing` / `size_mismatch` / `hash_mismatch` (422), `r2_error` (502).

<a id="public"></a>

## 7. Public routes and the legacy catalogs

**New public routes** under `/v2/products`, mirroring `/v2/creations` (public
CORS, cache headers, not in the OpenAPI document yet):

| Path                                        | Answers                                                         |
| ------------------------------------------- | --------------------------------------------------------------- |
| `/{project}`                                | Branches → releases (changelog, notes, labels, git tag, builds) |
| `/{project}/{branch}/latest`                | The release labelled Latest, else the highest version           |
| `/{project}/{branch}/{version}/{build}`     | `302` to the CDN file                                           |
| `/{project}/{branch}/{version}/{build}/sha` | The SHA-256 as text                                             |

They read a `release_catalog` view: one `jsonb` document per project, holding
releases whose `publish_date <= catalog_today()`, not hidden, not scheduled
for deletion, and only their published builds that aren't being deleted.

**Legacy data.** A SQL seed, `database/dev/releases_seed.sql`, copies
`sacr_*` and `blender_development_*` into the new tables with
`INSERT … SELECT` in the same database, skipping rows that exist: strips the
version prefix, marks dateless releases `undated`, turns each `changelog`
object into a document (each key a `##` heading over its text, in the
project's preset order, then Notes, then the rest), maps Blender Development's `notes` to
`notes_md` and `license_name` to the release, keeps every `cdn_path`, size and
hash, marks every build published, and sets Latest on each branch's highest
version (the legacy `display_order = 0` release in every branch). You apply it
yourself. `database/dev/releases_seed_check.sql` compares the result with the
legacy tables.

**`/v1` keeps working.** Until the admin panel is published, `/v1` and the
sites read the legacy tables, untouched, and releases published from the panel
appear only on `/v2`, the same as renders. At cutover, unlike renders,
**`/v1` isn't retired**: its download URLs are shared outside the sites. It's
re-pointed instead: `sacr_download_catalog` and
`blender_development_download_catalog` are recreated over the new tables with
the same JSON (prefix added back, the changelog split into the old object
by `changelogSections`, which needs the split done in the API or stored on
write, `size_label` and `MM/DD/YYYY` dates generated, and `changelogRef`
given as the unprefixed version when the release has a changelog, else
`null`), the two artifact lookups in
`src/v1/catalogs/database.ts` move to `release_builds`, and the legacy tables
are dropped after the `/v1` tests pass against the new views. The sites then
move to `/v2/products` on their own schedule.

<a id="markdown"></a>

## 8. Markdown

- One renderer, `renderMarkdown(source): string` in `@sedaia/lib`, used by the
  panel's preview now and by the sites when they show changelogs, so the
  preview is what visitors will see. The business site currently shows
  changelog text unrendered.
- `micromark` with the GFM extension (tables, task lists, strikethrough,
  autolinks). micromark escapes raw HTML by default, so nothing needs a
  separate sanitizer. Links get `rel="noopener noreferrer"`.
- Limits: 32 KB for the changelog, 16 KB for notes. Text is stored as written
  (line breaks kept, trimmed at the ends).

<a id="panel"></a>

## 9. Admin panel

A new **Downloads** group in the navigation shelf (`lib/dashboard/navigation.ts`),
beside Media, with one route: **Releases**. Pages follow the render pages'
structure and reuse their parts (status flags, actions menu, delete and
unsaved-changes dialogs, progress bar, step-up and danger confirmation).

| Route                                   | Page                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| `/dashboard/releases`                   | Project cards: name, latest per branch, draft and scheduled counts, **New project** |
| `/dashboard/releases/:project`          | Release list                                                                        |
| `/dashboard/releases/:project/create`   | Release editor                                                                      |
| `/dashboard/releases/:project/edit/:id` | Release editor                                                                      |
| `/dashboard/releases/:project/settings` | Project settings                                                                    |

**Release list.** Grouped or filtered by branch, sorted by version (or date),
with status label badges and the render list's state colours: orange draft,
blue scheduled, red scheduled for deletion. Each row shows the build count and
total size. The options menu follows the state, as for renders: Edit · Publish
· Delete for a draft; Edit · Unschedule · Delete when scheduled; Edit · Hide ·
Delete when live; Edit · Restore · Delete now when deleting.

**Release editor**, top to bottom:

1. **Details.** Branch select; version input with the prefix shown before it
   and the major and git tag (linked) updating live; requires version + basis,
   labelled with the project's target software; license; product name
   override. Branch and version lock after publishing.
2. **Builds.** One row per build: key, label, notes, file name (prefilled from
   the template), and a drop zone. Picking a file shows hashing progress, then
   upload progress, then the verified size and SHA-256. Rows can be added
   (multi-build projects), moved up and down, and deleted, and show their own
   state. A draft build in a live release has its own **Publish build** button.
   Single-build projects show one drop zone and no key.
3. **Changelog.** One Markdown editor with **Write** and **Preview** tabs,
   and buttons that insert a heading from the project's presets (Added /
   Changed / Fixed / Removed / Lite Rig).
4. **Notes.** The free-form Markdown area for extra notes, known issues,
   install steps or anything else, with the same editor.
5. **Status labels.** Toggle chips. Turning on an exclusive label that another
   release holds says which one it moves from (`Moves Latest from R7.4.0`).
   Disabled while the release is a draft.
6. **Publish.** Save and Publish, as in the render editor. The publish dialog
   takes the date (today or later) and offers Latest, checked when this would
   be the branch's highest version.

**Project settings.** Name, repository URL, git tag format, file name template,
changelog presets, target software, branches (key, prefix, description,
order), single or multi-build, and version folders. CDN prefix, branch keys and
prefixes lock once the project has a published release. Root and sudoers only.

<a id="guards"></a>

## 10. Permissions, audit and caching

**Guards.** The same as the render routes for now: `requireSession()` for
everything, `requireDangerConfirmed()` for delete now and for project
settings that change paths, with the typed version as confirmation on delete.
Project creation and settings need `requireRole('sudoer')`. Per-project grants
(like the storage grants) are a later item, built so they can be added without
reworking the routes, since the panel is built for several users.

**Audit.** Every write, success or failure, under `release.create`,
`release.update`, `release.publish`, `release.schedule`, `release.unschedule`,
`release.hide`, `release.delete`, `release.restore`, `release.purge`,
`release_build.create`, `release_build.update`, `release_build.upload`,
`release_build.publish`, `release_build.delete`, `release_label.set`,
`release_project.create`, `release_project.update`. Updates store changed
fields with old and new values; a changelog or notes edit stores the old and
new lengths and the headings added or removed rather than whole texts. A purge stores the whole row.

**Caching.** `/v2/products/{project}` responses carry
`Cache-Tag: catalog-releases-<project slug>`. Any change that affects a
published or scheduled release (publish, edit, label, hide, delete, purge)
purges that tag through `src/lib/cache-purge.ts`, plus the CDN URLs of any
files removed. Until the `/v1` cutover, nothing here touches `/v1`'s tags.

<a id="order"></a>

## 11. Build order

Each step is tested with Vitest (and the database migration test) before the
next starts, and committed on its own. When a step is finished, record it here
and end the report with a short, optimized prompt for the next step: what to
build and where, which decisions in this plan apply, and what not to redo,
since a fresh session starts from that prompt and this file.

1. **Migration `017`**: the five tables, view, triggers, grants, and the SACR
   and Blender Development project and branch rows. Rehearse on a throwaway
   local database. You apply it to Neon yourself. **Written 2026-12-12**
   (`database/017_release_management.sql`), rehearsed on a throwaway
   PostgreSQL 18 database, not yet on Neon. Beyond the DDL above: prerelease
   parts can't be empty (`1.0.0-beta..1`); `major` is taken with `substring`
   so a malformed version fails the version check rather than a cast; a
   project can't become single-build while a release has several builds; the
   single-build trigger locks the release row so concurrent inserts can't both
   get in; `cdn_path` must end in the build's file name; the changelog is one
   Markdown column, not a sections table. `release_catalog` has
   one row per project (`project_slug`, `data`), with branches as an ordered
   array. The runner's catalog checks cover it.
2. **Seed script** for the legacy rows, checked by comparing the rebuilt legacy
   JSON against the current views on a production copy (`../database/dev/prod_copy.py`).
   **Done 2026-12-12** as `database/dev/releases_seed.sql`. On a production
   copy (38 SACR releases, 90 builds; 12 Blender Development artifacts) the
   check found no differences in fields, changelogs, build order, release
   order or Latest. `version_sort` moved into the database and `undated` was
   added to `017` for it. Production does have `sacr_releases.changelog_ref`
   (17 of 38 empty); it isn't carried over.
3. **Shared pieces**: git tag and `changelogSections` helpers, response types in
   `@sedaia/types` (only what the sites will also read), `renderMarkdown` in
   `@sedaia/lib`. **Done 2026-12-12.** `@sedaia/lib` exports
   `gitTag(format, { version, prefix, branch })` (replaces in the view's
   order), `changelogSections(source)` → `{ intro, sections: [{ title, body }] }`
   (splits on the lowest ATX level present, skips fenced code, keeps repeated
   titles, round-trips the seed's format) and `renderMarkdown(source)`
   (micromark + GFM, raw HTML escaped, `javascript:` links dropped,
   `rel="noopener noreferrer"` on every link except `#` fragments).
   `@sedaia/types` `api/v2/responses` has `ProductCatalog` → `ProductBranch` →
   `ProductRelease` → `ProductBuild` and `ReleaseStatusLabel`, matching
   `release_catalog` exactly; admin types stay in `apps/api-worker`.
4. **API: projects and releases** without files: CRUD, changelog, notes, labels
   with exclusivity, `updatedAt` checks, audit. Tests for version format and
   prefix, duplicate versions, label moves and the deprecated/latest rule.
   **Done 2026-12-12** in `apps/api-worker/src/v2/admin/releases/`, mounted at
   `/v2/admin/releases`: `GET`/`POST /projects`, `PATCH /projects/{slug}`,
   `GET`/`POST /projects/{slug}/releases`, `GET`/`PATCH /{id}`, `PUT /{id}/labels`.
   Files: `projects.ts` and `release.ts` (routes), `sql.ts`, `schemas.ts` (Zod),
   `types.ts` (admin responses), `versions.ts`, `labels.ts`, `audit.ts`,
   `errors.ts`, `request.ts`. Errors are `{ code, message }`, except the
   `Confirmation required` 403, which keeps the `{ error }` shape the panel's
   step-up flow reads. The SQL was run against a throwaway PostgreSQL 18 with
   `017` applied (duplicates, branch removal, deferred reorder, stale checks,
   label moves). Decisions made while building it:
    - A version may be sent with its branch's prefix (`R7.4.1`), which is
      dropped; another branch's letter is refused (400), not dropped.
    - `PATCH /{id}` is partial (fields left out keep their value) and skips the
      write, so `updated_at` doesn't move, when nothing changed. `hidden` is part
      of it and is refused before a release is published; audited as
      `release.update` (no separate `release.hide`).
    - `PATCH /projects/{slug}` sends every setting and all branches (display
      order = array order; left-out branches are removed, refused with 409 while
      they have releases). Once any release is published or scheduled, the
      slug, `cdn_prefix`, `version_folders` and existing branches' prefixes are
      locked (409); before that, changing `cdn_prefix`, `version_folders` or a
      prefix uses up a danger confirmation inside the transaction.
    - `PUT /{id}/labels` sends the whole set. No `updatedAt` check: labels don't
      touch `releases.updated_at`, so a move doesn't make the other release's
      editor stale. A per-project advisory lock serializes label changes.
      Clearing every label is allowed in any state.
    - Constraint errors map to 409 by name (`errors.ts`); writes to a published
      or scheduled release purge `catalog-releases-<slug>` (`catalogReleasesTag`
      in `src/lib/cache-purge.ts`).
    - `POST /projects/{slug}/releases` takes no builds yet; step 5 adds them.
    - The admin CORS `allowMethods` now includes `PATCH`, which the render
      routes needed too.
5. **API: builds and uploads**: build CRUD and order, the single-build rule,
   presigned upload and finish with hash verification. Tests for missing, short
   and mismatched uploads and abandoned uploads.
   **Done 2026-12-12**: `builds.ts` (`POST /{id}/builds`,
   `PATCH /{id}/builds/{buildId}`, `PUT /{id}/builds/order`), `uploads.ts`
   (`POST …/upload`, `POST …/upload/finish`, `GET …/file`), `files.ts` (staging key,
   streamed SHA-256), and `src/lib/r2-presign.ts` (aws4fetch; the storage
   panel's `create.ts` can reuse it). `POST /projects/{slug}/releases` takes an
   optional `builds` array. Tests in `builds.test.ts`; the SQL ran against a
   throwaway PostgreSQL 18 with `001`–`017` applied, as `sedaia_admin_api`.
   Decisions made while building it:
    - **`017` now also adds** `admin.storage_uploads.sha256` (and a
      `(bucket, key)` index), so finish checks the hash declared at the start.
      Folded in rather than a new migration, since nothing is in production.
    - `ReleaseResponse.builds` are now full `ReleaseBuild`s (notes, hash,
      content type, `cdnPath`, `publishedAt`, `updatedAt`); the list keeps
      summaries. `LockedRelease` has `multiBuild`.
    - The build key may be left out for a single-build project, which gets
      `bundle`; a multi-build project's builds need one (400). A second build
      in a single-build project is refused 409 before the insert, including
      two in a create body.
    - Adding a build is refused for a scheduled release (unschedule it first).
      A build's key, file name and file are locked once it's published or its
      release is scheduled. Nothing changes while the release or the build is
      scheduled for deletion (409).
    - `PATCH` build checks the build's own `updatedAt`. A new file name on an
      uploaded draft build forgets its verified file and deletes the old
      staging object after commit: upload again.
    - `PUT …/order` sends `{ buildIds }`, which must be exactly the release's
      builds (409 `stale_row` otherwise); only moved rows are written.
    - Upload start answers
      `{ upload: { id, url, method, headers, expiresAt }, release }`, not a bare `ReleaseResponse`. It forgets any verified file
      (the `PUT` replaces the object at the same key), drops earlier upload
      rows for the key, and allows a content type list
      (`RELEASE_BUILD_CONTENT_TYPES`; no HTML, SVG, XML or script). The URL
      lasts 15 minutes; the upload can be finished for a day
      (`RELEASE_UPLOAD_FINISH_WINDOW`), then it's abandoned (404, row and
      object removed). Only the starting user's latest upload finishes.
    - Finish verifies without holding the release lock (`head()` for size,
      then a `DigestStream`), then locks and re-checks; a newer upload started
      meanwhile gets 409. Any 422 removes the object and the row.
    - Starting needs the `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and
      `R2_ACCOUNT_ID` bindings (none are in `wrangler.jsonc` yet) and the
      bucket's CORS rule; without them it answers 500 and changes nothing.
      Local dev can't use the flow, since the URL is for the real bucket.
    - Nothing yet removes the objects of abandoned uploads that are never
      finished: the storage cleanup cron isn't built. Step 7's purge runner
      should take expired `admin.storage_uploads` rows too.
    - `GET …/file` answers 409 for a published build (step 6 empties staging)
      and 404 before a file is verified.
6. **API: publishing**: publish, schedule, unschedule, per-build publish,
   partial-copy rollback, existing-object refusal, cache purge.
   **Done 2026-12-12** in `publish.ts`: `POST /{id}/publish`,
   `POST /{id}/unschedule`, `POST /{id}/builds/{buildId}/publish`. `files.ts`
   gained `cdnPath`, `downloadsKey` and `copyObject` (streamed through
   `FixedLengthStream`, as renders copy). Tests in `publish.test.ts` against an
   in-memory bucket; the SQL ran against a throwaway PostgreSQL 18 with
   `001`–`017` applied, as `sedaia_admin_api` (publish, schedule, labels,
   unschedule, the `cdn_path` unique and file-name checks, `release_catalog`).
   Decisions made while building it:
    - Every body carries `updatedAt` (the release's, or the build's for a
      per-build publish), checked as `PATCH` does: `{ updatedAt, date?, labels }`
      for publish, `{ updatedAt }` for the others.
    - `date` is compared with `catalog_today()`; a past date is 400. A later
      date audits as `release.schedule` (the files are copied then, as §5
      says), today as `release.publish`. Labels follow `checkLabels` for the
      state the release goes into and are set with `setLabels` in the same
      transaction.
    - Builds scheduled for deletion are left out of a publish. A release with
      no other builds, or any of them without a verified upload, gets 409
      `not_publishable` with `builds: [keys]`; an object already at a target
      gets 409 `object_exists` with `paths`. Neither copies anything.
    - Locks: `pg_try_advisory_xact_lock` on `releases:id:<id>` (409 when held,
      as renders do), then `pg_advisory_xact_lock` on each
      `release_builds:path:<path>`, taken in sorted order.
    - A failed copy deletes the copies already made (502 `r2_error`); so does
      any throw before commit, including a `release_builds_cdn_path_key`
      violation (409). Staged files are deleted after commit, and a failure
      there is only logged.
    - Per-build publish needs a published or hidden release; a draft or
      scheduled release is published as a whole.
    - Unschedule copies each published build's CDN file back to its staging
      key before the row changes, then clears `publish_date`, the builds'
      `cdn_path` and `published_at`, and every label (a draft takes none). The
      CDN copies are deleted after commit, and their URLs purged along with
      the catalog tag (`purgeCatalog` takes R2 keys now).
    - Every successful publish, build publish and unschedule purges
      `catalog-releases-<slug>`, even when scheduled, since labels may have
      moved off a live release.
7. **API: deletion**: soft delete, restore, delete now, and the purge runner
   shared with renders.
   **Done 2026-12-12**: `delete.ts` (`DELETE /{id}`, `POST /{id}/restore`,
   `DELETE /{id}/builds/{buildId}`, `POST /{id}/builds/{buildId}/restore`),
   `cleanup.ts` (the release purge, build purge and abandoned uploads),
   `src/v2/admin/lib/purge.ts` (the shared `runPurge`, `cronAudit` and
   `purgeAfterRun`, which the render purge now uses too) and
   `src/v2/admin/cleanup.ts` (the cron entry: renders, then releases, each
   isolated so one throwing doesn't stop the other). Tests in `delete.test.ts`
   and `cleanup.test.ts`; the render cleanup's tests pass unchanged. The SQL
   ran against a throwaway PostgreSQL 18 with `001`–`017` applied, as
   `sedaia_admin_api`. Decisions made while building it:
    - `RELEASE_DELETE_GRACE` is `1 day` for a draft and `7 days` for a
      published, hidden or scheduled release (a scheduled one's files are on
      the CDN). A deleted release keeps its labels, so restoring brings them
      back; it's out of the catalog meanwhile.
    - Every body carries `updatedAt` (the release's, or the build's on build
      routes). Delete now is a `DELETE` on a release already scheduled for
      deletion with `confirmVersion` (its displayed version, `R7.4.1`): the
      typed version is checked before the danger confirmation is used up, so
      a typo costs nothing. It makes the row due inside the transaction, then
      removes the files and row and answers 204; on an R2 failure the row
      stays due for the cron trigger (502).
    - Restore is refused (409) once `delete_after` has passed, since the cron
      trigger may be removing it. Build restore audits as
      `release_build.restore`, which §10 didn't list.
    - A draft build's row goes at once with any pending upload rows of its
      key, then its whole staging folder (a failure there is only logged). A
      published build gets 7 days, refused (409 `last_published`) when no
      other published build of the release is left that isn't itself being
      deleted.
    - The purge runner deletes each build's whole staging folder (renamed and
      abandoned uploads included) and its CDN file, then the row; releases
      and builds are separate batches of `RELEASE_PURGE_BATCH`. A due build
      in a due release goes with the release. Both audit `release.purge` with
      the whole row (a build's has `buildId`). One cache purge per run covers
      the catalog tags of projects that lost a published file and the removed
      `downloads/` URLs.
    - Abandoned uploads: expired `admin.storage_uploads` rows under
      `staging/releases/`, up to `RELEASE_UPLOAD_CLEANUP_BATCH`. The row is
      claimed first with `DELETE … RETURNING`, so a newer upload of the key
      keeps its object, and the object is deleted unless a verified build
      points at the key. Audited as `release_build.upload` with `stage`
      `abandoned`. The storage panel's own uploads aren't touched.
8. **Public `/v2/products` routes** and their cache tags.
   **Done 2026-12-12** in `apps/api-worker/src/v2/products/`: `index.ts`
   (routes), `lookup.ts` (`findBranch`, `latestRelease`, `findRelease`,
   `findBuild`, each throwing the public 404), `schemas.ts` (Zod for
   `ProductCatalog`). `Catalogs` gained `products`
   (`catalog(slug)` → the project's `release_catalog` row or null, and
   `downloadUrl`), beside `creationRenders`. Tests in `products.test.ts`; the
   route query and lookups ran against a throwaway PostgreSQL 18 with
   `001`–`017` and `releases_seed.sql` (SACR and Blender Development, Latest
   moved to a lower release, a scheduled higher version, hidden, scheduled,
   deleting and draft releases, deleting and unpublished builds). Decisions
   made while building it:
    - Every route reads one row of the view by `project_slug`; branch,
      release and build are found in TypeScript. Nothing reads the tables.
    - `latest` answers the bare `ProductRelease`: the one labelled Latest,
      else the branch's first release (the view orders by `version_sort`
      descending). A branch with no public release is 404.
    - The version goes through `normalizeVersion` with the branch's prefix,
      so `R7.4.1` and `7.4.1` both work; another prefix, a lowercase one or a
      malformed version is 404 (`Release not found`), not 400.
    - 404 messages: `Project not found`, `Branch not found`,
      `Release not found`, `Build not found`, in the `{ code, message }` shape.
    - `publicCacheHeaders` takes `tag` as a function of the request too, read
      before the route runs; the catalog, latest, `302` and `sha` answers all
      carry `catalog-releases-<project>`. Errors carry no cache headers.
    - Not in the OpenAPI document, as `/v2/creations` isn't.
9. **Panel: projects page and release list.**
   **Done 2026-12-12** in `apps/sedaia-admin`: `pages/private/releases/`
   (`ReleaseProjects.tsx`, `ReleaseList.tsx`), `components/releases/projects/ProjectCard.tsx`,
   `components/releases/list/` (`ReleaseListItem`, `ReleaseFilters`, `ReleaseLabelBadges`,
   `PublishReleaseDialog`, `DeleteReleaseDialog`), `api/releases/` (`listReleaseProjects`,
   `listReleases`, `publishRelease`, `unscheduleRelease`, `setReleaseHidden`, `deleteRelease`,
   `restoreRelease`, `releaseErrorMessage`), `lib/releases/` (`compareVersions`, sort, filters,
   `groupByBranch`, `buildTotals`, `formatBytes`, `releaseActions`, `isHighestOnBranch`,
   `projectCrumb`; `fixtures.ts` is test data), `types/releases.ts` (the admin types, mirrored)
   and `styles/releases/`. Routes `/dashboard/releases` and `/dashboard/releases/:project`; the
   **Downloads** group sits beside Media in the Asset Management section. Vitest specs for every
   helper, the row, both dialogs, the card and the list page. Decisions made while building it:
    - The list reuses the render list's frame, header, filter pane, flags, options menu
      (`RenderActionsMenu`) and `SortHeader`, which is now generic over its column type. Rows
      carry both `render-list-item` and `release-list-item`; `data-state` sets the colours
      (orange draft, blue scheduled, red deleting; hidden reads as italic).
    - Branch filter: empty shows every branch grouped under a heading row, in the project's
      branch order; a chosen branch is one group. State and version-text filters too. Sorting is
      always on: version (default, highest first) or publish date, drafts counted as newest,
      ties by version. `compareVersions` follows `release_version_sort`.
    - Options by state (`releaseActions`): a hidden release offers **Unhide** in place of Hide,
      and a release scheduled for deletion opens as **View** (as renders do), with Restore only
      until `deleteAfter`. Unschedule, Hide, Unhide and Restore run at once; a refusal shows in
      the row's date cell. First delete is a plain confirmation (no typed version, no step-up);
      delete now needs the typed `displayVersion` and goes through `withConfirmation`.
    - The list's quick publish takes a date and **Mark as Latest**, checked when no published,
      hidden or scheduled release on the branch is higher (`isHighestOnBranch`).
    - Each row shows the builds not scheduled for deletion, with `(n missing)` for unverified
      ones, and their total verified size.
    - Crumbs come from the slug (`projectCrumb`: `Sakura Character Rig`), since they're built
      before the project loads. An unknown slug throws a 404 the page error shows as not found.
      `PageError` now uses `releaseErrorMessage`, which reads `{ code, message }` and `{ error }`.
    - **Not yet built:** the New project button (step 12) and the list's create link (step 10).
      Edit and View navigate to `/dashboard/releases/:project/edit/:id`, built as a string until
      step 10 adds the route. The Downloads group uses the `git` icon; there's no download icon.
10. **Panel: release editor**, details, changelog, notes and labels.
    **Done 2026-12-12** in `apps/sedaia-admin`: `pages/private/releases/ReleaseEditor.tsx`,
    `components/releases/editor/` (`ReleaseDetailsFieldset`, `MarkdownEditor`,
    `StatusLabelsFieldset`, `BuildsFieldset`, `UnscheduleReleaseDialog`), `lib/releases/editor/`
    (`form.ts`: `parseVersion`, `displayMajor`, `releaseGitTag`, `gitTagUrl`, `releaseForm`,
    `releaseCreateBody`, `releaseChanges`, `versionEditable`, the size limits; `labels.ts`:
    `labelHolder`, `conflictingLabel`, `toggleLabel`, `sameLabels`; `markdown.ts`:
    `insertHeading`, `sectionLevel`; `save.ts`: `createReleaseSave`), `api/releases`
    (`getRelease`, `createRelease`, `patchRelease`, `setReleaseLabels`), the `ReleaseCreate` and
    `ReleaseEdit` types, and `styles/releases/editor/_release-editor.scss`. Routes
    `/dashboard/releases/:project/create` and `/:project/edit/:id` (crumbs Create and Edit) are
    children of `/:project`, so `paths.dashboard.releases(slug).edit(id)` and `.create()` are
    typed; the list's rows navigate with them and its header has a **+** create link. Vitest
    specs for every helper, each fieldset and the page. Decisions made while building it:
    - The editor reuses the render editor's frame, header, form panels and buttons (its
      stylesheet's `#render-editor` rules now cover `#release-editor`; the form carries
      `.render-form`), and `createEditable`, `ResetButton` and `UnsavedWarningDialog` as they are.
      `PublishButtons` and `PublishConfirmDialog` are written around a render's schedule field and
      gallery text, so the editor uses the list's `PublishReleaseDialog` (date and **Mark as
      Latest**, checked by `isHighestOnBranch`) for a draft, and its own
      `UnscheduleReleaseDialog` for a scheduled release. Neither shows while the form is unsaved.
    - Save sends only the fields that changed (`releaseChanges` compares as the API stores them:
      trimmed, empty as `null`, the version without its prefix), then `PUT /labels` when the
      labels changed on a release that isn't a draft. A save that fails at the labels carries on
      from the patched release, as the render save does. A new release's Save creates the draft
      and moves to its edit page; Save & Exit returns to the list.
    - The version field shows the branch prefix in front of it and takes the version with or
      without it; another letter, a malformed version or one the branch already has (from the
      project's list) sets the field's custom validity, so the browser holds the submit. The
      major and git tag follow it as it's typed; the tag links to `<repositoryUrl>/tree/<tag>`.
      Branch and version are disabled once the release isn't a draft.
    - Requires is a version and a basis select (`stated`, `current at release`), labelled with
      the project's `targetSoftware`; the basis is only sent with a version.
    - Changelog and notes are one `MarkdownEditor` each: Write and Preview tabs (the preview is
      `renderMarkdown`'s output), a size counter against 32 KB / 16 KB that turns red and
      disables Save past the limit, and, for the changelog, a button per `changelogPresets`
      title. `insertHeading` puts the heading on its own line at the caret, at the lowest ATX
      level the document already uses (outside fenced code), else `##`.
    - Status label chips are disabled for a draft. Turning on an exclusive label another release
      holds lists `Moves Latest from R7.4.0` (the holder is found in the project's list: Latest
      on the same branch, Recommended anywhere). Latest and Deprecated each disable the other.
    - A release scheduled for deletion opens read-only: Details disabled, the Markdown editors
      `readonly` (their preview still works), chips and Save disabled, and a note pointing to the
      list's Restore. A release of another project, or an unknown project, is a 404.
    - Builds are a read-only table (label, key for multi-build projects, file name, size, state)
      with a note that the editor can't add or upload them yet. A draft made in the editor can't
      be published until step 11, since publishing needs a build with a verified file.
11. **Panel: builds**, hashing worker, upload progress, per-build publish.
    **Done 2026-12-12** in `apps/sedaia-admin`: `components/releases/editor/` (`BuildsFieldset`,
    `BuildRow`, `NewBuildRow`, `BuildFields`, `BuildFile` with `RefusalMessage`), `api/releases/`
    (`builds.ts`: `createBuild`, `patchBuild`, `orderBuilds`, `startBuildUpload`, `putBuildFile`,
    `finishBuildUpload`, `publishBuild`, `deleteBuild`, `restoreBuild`; `send.ts`, the shared
    `sendRelease` and routes; `releaseErrorDetails`), `lib/releases/editor/` (`builds.ts`: the lock
    rules, `buildFileName`, `buildChanges`, `buildCreateBody`, `moveBuild`, `uploadContentType`, the
    mirrored limits and content types; `sha256.ts`; `hash-worker.ts` and `hash-file.ts`;
    `upload.ts`: `uploadBuildFile`), the `ReleaseBuildCreate` and `ReleaseBuildEdit` types and the
    build row styles. Vitest specs for the helpers, the hash (against `node:crypto`), the upload
    flow, the error details and the fieldset. Decisions made while building it:
    - Each row saves on its own (**Save build**, `PATCH` with the build's `updatedAt`), not with the
      release's Save. Its inputs carry a `form` attribute naming no element, so they stay out of
      the release form: Enter and their validation don't submit or hold it; Enter saves the row.
    - Build writes don't change the release's `updatedAt`, so the page takes only `builds` from
      their answers and revalidates the list; it refetches the release too unless the form has
      unsaved changes, which the next save's refetch then catches up. Rows are keyed by build id
      and reset only when their own saved fields change, so an upload or edit in one row survives
      another row's write.
    - SHA-256 is our own incremental implementation (`Sha256`), since Web Crypto only hashes a
      whole buffer and no hashing package is installed. The worker reads 4 MB parts. Files are
      refused before hashing when empty or over 5 GB; a type the API doesn't allow, or none (a
      `.blend`), goes as `application/octet-stream`.
    - The presigned `PUT` goes through `sendFiles` and `putBuildFile` (`XMLHttpRequest`, no
      cookies; the bucket's refusal keeps only its status). **Stop** aborts the hash or the `PUT`;
      an upload left unfinished is the cron's abandoned upload.
    - The drop zone is replaced by a note while the file is locked (published build, scheduled
      release, being deleted) or the key or file name have unsaved changes, since the staged file
      sits under the file name.
    - A new build's file name follows the template as the key is typed (`{build}` is the key;
      empty until one is typed) until the file name is edited by hand. A single-build release with
      no build shows its row to add one by itself, with no key and no Cancel; multi-build projects
      get **Add build**, hidden while the release is scheduled or being deleted.
    - Up and down send every id (deleted builds included) to `PUT /builds/order`.
    - **Publish build** (a draft build in a published or hidden release, needing a verified file)
      and **Delete** are confirmed inside the row; the text says whether the delete is immediate
      (draft) or in 7 days. A build being deleted shows its date and **Restore** until then.
    - Refusals show their message plus `releaseErrorDetails`: the builds without a file
      (`not_publishable`), the paths taken (`object_exists`), or the declared and stored values of
      a size or hash mismatch. The list's publish dialog still shows only the message.
    - Leaving the page during an upload doesn't warn; the upload is dropped and left to the cron.
12. **Panel: project settings.**
    **Done 2026-12-12** in `apps/sedaia-admin`: `pages/private/releases/ProjectSettings.tsx`,
    `components/releases/settings/` (`ProjectFieldset`, `BranchesFieldset`), `api/releases/projects.ts`
    (`createProject`, `patchProject`), `lib/releases/settings/` (`projectForm`, `projectBody`,
    `projectChanged`, `pathChanges`, `branchRow`, `branchProblem`, `moveRow`, `freePrefix`,
    `parsePresets`, `slugify`, `settingsPreview`, `canManageProjects`, the mirrored patterns),
    `lib/leave-guard.ts` (`createLeaveGuard`), the `ReleaseProjectInput` type, `sessionState` in the
    test fixtures and `styles/releases/settings/_project-settings.scss`. Routes `/dashboard/releases/create`
    (crumb New Project; static, so it's matched before a slug) and `/:project/settings` (crumb
    Settings). Vitest specs for the helpers, the calls and the page; the list's spec now checks the
    Settings link. Decisions made while building it:
    - One page for both: no `:project` creates, with Create and Create & Exit. Root and sudoers
      only (`canManageProjects` on the session's role): anyone else gets a note in the form's place,
      and the projects page's **New project** and the list's **Settings** links show only for them.
    - The whole form is one `createEditable<ProjectForm>`, compared through `projectBody` (as the
      API stores it), so "unsaved" ignores whitespace and blank preset lines. Presets are a textarea,
      one per line, trimmed and deduplicated.
    - A new project's slug follows its name (`slugify`) until the slug is typed. Slugs and CDN
      folders other projects use set the field's custom validity, as a repeated branch key or prefix
      does on its row.
    - Every `PATCH` goes through `withConfirmation`, which only asks when the API answers 403
      `Confirmation required`. While the project is unpublished, a note under the form names what
      will ask (`pathChanges` mirrors the API: CDN folder, version folders, the prefix of a branch
      whose key is kept). Cancelling the password dialog leaves the form with no error.
    - Once `published`, the slug, CDN folder, version folders and saved branches' keys and prefixes
      are disabled; new branches stay editable. Removing a branch with releases is left to the API's
      409, shown as its message. A new branch gets the first free prefix letter.
    - The git tag format and file name template preview for the first branch with version `1.2.0`
      (and build `Pack` for multi-build). The git tag field's pattern requires `{version}`.
    - Save stays on the page and moves to `/:slug/settings` when the slug is new or changed;
      Save & Exit goes to the project's release list. Both refresh the projects query.
    - The leave guard is now `createLeaveGuard`; the release editor still has its own inline copy,
      which can move to it.
13. **End-to-end tests** in the style of the render editor's: create a
    multi-build release, upload, publish, add an RC build to it, publish that,
    move Latest, delete and restore.
    **Done 2026-12-12** as a Vitest integration test, not a browser one: the render editor
    has no end-to-end tests and the repo has no Playwright. The route tests mock each SQL
    function, so the flow runs against a real PostgreSQL instead:
    `apps/api-worker/src/v2/admin/releases/flow.db.test.ts`, with `src/test/workers.ts` (an
    in-memory R2 bucket, `FixedLengthStream` and `crypto.DigestStream` for Node, `sha256`).
    `npx nx run api-worker:test-db` runs `*.db.test.ts` against the dev container
    (`database:dev-migrate` first); `test` skips them unless `TEST_DATABASE_URL` is set, and
    the URL must be local. Passed against a throwaway PostgreSQL 18 with `001`–`017`, and found
    no bugs. Decisions made while building it:
    - The app is called through `app.request()` with both Hyperdrive bindings pointed at the
      test database. The admin connection adds `options=-c role=sedaia_admin_api`, so the grants
      production uses are checked. The run makes its own sudoer, an `authenticated` session row
      and a project `e2e-flow-<hex>` (CDN prefix `e2e/flow-<hex>/`, branches `release` R and
      `beta` B), then deletes their rows and the account's audit entries.
    - Presigning runs for real with dummy R2 credentials. The test checks that the URL is signed
      for `<STORAGE_BUCKET>/staging/releases/<build id>/<file name>`, then "PUTs" by writing that
      key into the bucket.
    - Steps, in order and sharing state: create the project and `B1.0.0` with Pack and Lite, then
      add RC1; publish refused 409 `not_publishable` with all three keys; finish refused 422
      `object_missing` (no PUT), `size_mismatch` (short) and `hash_mismatch` (same length, other
      bytes), each leaving no staging object and no `storage_uploads` row; three verified uploads
      and `GET …/file`; publish as Latest (CDN paths and bytes, staging emptied, public catalog and
      `latest`); RC2 added to the live release, uploaded and published on its own, with the other
      builds' `publishedAt` unchanged; `B1.1.0` published as Latest takes the label, and
      `PUT /labels` moves it back; a draft build deleted at once (staging folder gone), a
      published one given 7 days (out of the catalog, CDN file kept) and restored; the release
      deleted (labels kept, out of the catalog, `latest` falls to `B1.1.0`) and restored; the
      audit trail has each action.
    - Not covered: delete now (needs a danger confirmation), the purge runner, unscheduling and
      the panel itself. `cleanup.test.ts`, `publish.test.ts` and the panel's Vitest specs cover
      those with mocks.

<a id="later"></a>

## 12. Later

- **CI publishing.** Project repositories publish through the same service:
  a per-repository credential (or GitHub OIDC), a manifest that creates a
  draft release with its builds and changelog document, presigned uploads, and
  finish/publish calls. The [release publishing plan](archive/docs/plans/release-publishing.md)'s
  workflow side still applies; its API side is replaced by this plan's routes
  under a non-session auth path.
- **`/v1` cutover** and the sites' move to `/v2/products` (see
  [Public routes](#public)), after the admin panel is published.
- **Per-project permissions** for other users.

<a id="open"></a>

## 13. Open questions

1. **The status label set.** Latest (exclusive per branch), Recommended
   (exclusive per project), LTS and Deprecated. Is that the right set, and the
   right scope for each?
2. **Latest by hand or by default.** The plan sets Latest only when you choose
   it, with the publish dialog suggesting it for the highest version. Should
   publishing the highest version move it automatically instead?
   _Decided 2026-12-13 ([CI keys plan](ci-keys-plan.md)): Latest is applied automatically by a
   cron job, still to be built; Recommended stays a manual label._
3. **License per release.** Blender Development stores a license per artifact.
   Is one license per release enough, or can builds of one version differ?
