# Storage Access Plan

File management for the R2 bucket from `apps/sedaia-admin`, through new
`/v2/admin/storage` routes on the Hono Worker (`apps/api-worker`). Each user
gets a home folder and sees only the folders they're granted. Bucket analytics
come from Cloudflare's GraphQL API; per-user figures come from our own records.

Written 2026-11-24.

## Contents

1. [Decisions made](#decisions)
2. [What "access" means here](#meaning)
3. [Permission model](#model)
4. [Schema](#schema)
5. [Checking a request](#checks)
6. [Routes](#routes)
7. [Uploads](#uploads)
8. [Analytics](#analytics)
9. [Admin panel](#panel)
10. [Adding groups later](#groups)
11. [Build order](#order)
12. [Open questions](#open)

<a id="decisions"></a>

## 1. Decisions made

| Question          | Decision (2026-11-24)                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Bucket            | `sedaia-web-platform-storage`, bound as `ASSETS_BUCKET` (shared with the [catalog admin plan](catalog-admin-plan.md#decisions)). |
| Public or private | Everything in the bucket is public on `assets.sedaia-designs.org`. Only public assets go on the CDN; there is no private bucket. |
| Who gets grants   | Individual users only. The model and code are shaped so permission groups can be added without reworking them ([§10](#groups)).  |
| Enforcement       | In the Worker. R2 has no per-user permissions, so the binding and S3 keys can reach the whole bucket.                            |

<a id="meaning"></a>

## 2. What "access" means here

Because every file is public, the permissions control **management and
visibility in the panel**: listing, viewing details, uploading, overwriting,
moving and deleting. They don't stop anyone downloading a file whose URL they
know. That is intended: nothing private belongs in this bucket.

<a id="model"></a>

## 3. Permission model

A **grant** gives one user one access level on one folder (an R2 key prefix
ending in `/`) in one bucket. A grant covers everything below its folder.

| Level    | Allows                                                                                                                                       |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `read`   | List the folder, view file details and analytics for it.                                                                                     |
| `write`  | `read`, plus upload **new** files and create subfolders.                                                                                     |
| `delete` | `write`, plus overwrite, move and delete existing files. Overwriting a public file is destructive (old copies stay cached), so it sits here. |
| `manage` | `delete`, plus grant and revoke access to this folder, up to `manage`.                                                                       |

Levels are ordered, so a user's access to a key is the highest level among the
grants whose folder contains it. Grants only add access; there are no deny
rules. That keeps the rule "highest level wins" true once groups exist.

**Roles:**

- **root** has `manage` on the whole bucket implicitly, with no grant rows.
- **sudoer** manages user accounts, but holds storage access only through
  grants like anyone else. Root gives sudoers `manage` on the folders they
  look after.
- **user** has only their grants.
- Nobody can grant a level higher than they hold on that folder, or grant on a
  folder outside the ones they manage.

**Home folders:** creating a user also creates a `delete` grant on
`users/<home>/` ([open question 1](#open) covers the folder name). It's a
normal grant row, so it can be raised, lowered or revoked.

**Existing catalog folders** (`creations/`, `downloads/`) have no grants, so
only root can see them until root grants them out.

<a id="schema"></a>

## 4. Schema

Migration `019_admin_storage_access.sql`:

```sql
CREATE TYPE admin.storage_level AS ENUM ('read', 'write', 'delete', 'manage');

CREATE TABLE admin.storage_grants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket text NOT NULL,
    -- '' is the bucket root; otherwise a folder ending in '/'.
    prefix text NOT NULL CHECK (
        prefix = '' OR (prefix ~ '^([A-Za-z0-9._-]+/)+$' AND prefix !~ '(^|/)\.{1,2}/')
    ),
    level admin.storage_level NOT NULL,
    -- The grantee. Groups add a nullable group_id beside it (see §10).
    user_id uuid NOT NULL REFERENCES admin.users(id) ON DELETE CASCADE,
    granted_by uuid REFERENCES admin.users(id) ON DELETE SET NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (bucket, prefix, user_id)
);
CREATE INDEX storage_grants_user_id ON admin.storage_grants (user_id);

-- Files uploaded through the panel: per-user usage, history and quotas.
CREATE TABLE admin.storage_objects (
    bucket text NOT NULL,
    key text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
    content_type text,
    uploaded_by uuid REFERENCES admin.users(id) ON DELETE SET NULL,
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (bucket, key)
);
CREATE INDEX storage_objects_uploaded_by ON admin.storage_objects (uploaded_by);

-- Uploads that have a presigned URL but haven't been finalized.
CREATE TABLE admin.storage_uploads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket text NOT NULL,
    key text NOT NULL,
    expected_size bigint NOT NULL CHECK (expected_size > 0),
    content_type text NOT NULL,
    overwrite boolean NOT NULL,
    user_id uuid NOT NULL REFERENCES admin.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
```

Files put in the bucket outside the panel (by hand, or by CI under the
[release publishing plan](release-publishing.md)) have no `storage_objects`
row. They still list and obey grants, because the browser reads R2 directly;
they just don't count towards anyone's usage.

<a id="checks"></a>

## 5. Checking a request

All of this lives in `v2/admin/storage/access.ts`, and every storage route goes
through it.

1. **Normalize the key or folder** before anything else. Reject a leading `/`,
   `..` or `.` segments, empty segments, backslashes, control characters, and
   anything that changes under Unicode NFC normalization. Folders always end in
   `/`, so `users/al/` never matches `users/alice/`.
2. **Resolve the user's grants** with `resolveGrants(db, session)`, which returns
   `{ bucket, prefix, level }[]` (root gets one entry for `''` at `manage`).
   This function is the **only** place that knows where grants come from, and
   it's the one that changes when groups arrive.
3. **Find the effective level**: the highest level among grants whose prefix the
   key starts with. Compare it with the level the action needs.
4. **Both ends of a move or copy** are checked: `delete` on the source, `write`
   on the destination (`delete` if it overwrites).
5. **Failures** answer `404` rather than `403` for keys the user can't `read`, so
   the panel doesn't reveal that other users' files exist. Each refusal is
   written to `admin.audit_log` with result `denied`.

**Listing.** `GET /list?prefix=` behaves differently depending on coverage:

- The user holds a grant covering the prefix: list R2 with `prefix` and
  `delimiter: '/'`, paging with R2's cursor.
- The prefix is only an ancestor of their grants (say `users/` when they hold
  `users/alice/`): **don't call R2**. Return made-up folder entries leading
  to their grants, so the browser can navigate there without seeing others.
- Neither: `404`.

<a id="routes"></a>

## 6. Routes

Every route sits under `/v2/admin/storage`, requires `requireSession()`, and
validates with `@hono/zod-openapi` schemas.

| Method   | Path                   | Needs                                   | Does                                                              |
| -------- | ---------------------- | --------------------------------------- | ----------------------------------------------------------------- |
| `GET`    | `/roots`               | session                                 | The folders this user can open (their grants' prefixes)           |
| `GET`    | `/list`                | `read`                                  | Folders and files under a prefix, paged                           |
| `GET`    | `/object`              | `read`                                  | One file's details: size, ETag, type, uploaded, uploader if known |
| `POST`   | `/uploads`             | `write` (`delete` to overwrite)         | Start an upload; returns a presigned PUT URL ([§7](#uploads))     |
| `POST`   | `/uploads/{id}/finish` | the upload's owner                      | Verify the object and record it                                   |
| `POST`   | `/move`                | `delete` + `write`                      | Copy then delete (R2 has no rename)                               |
| `DELETE` | `/object`              | `delete`, danger confirmation           | Delete one file                                                   |
| `GET`    | `/grants`              | `manage` on the folder                  | Grants on a folder and its subfolders                             |
| `PUT`    | `/grants`              | `manage`, passkey step-up               | Create or change a grant                                          |
| `DELETE` | `/grants/{id}`         | `manage`, passkey step-up               | Revoke a grant                                                    |
| `GET`    | `/usage`               | session (own); `manage` for other users | Per-user bytes and file counts from `storage_objects`             |
| `GET`    | `/analytics`           | `manage` on `''` (root)                 | Bucket metrics from Cloudflare ([§8](#analytics))                 |

**Guards:**

- Deleting or overwriting a file uses `requireDangerConfirmed`, the
  single-use password check migration 018 added for exactly this case.
- Changing grants uses `requireElevated` (passkey step-up), like other user
  management.

**Audit actions:** `storage.upload`, `storage.overwrite`, `storage.move`,
`storage.delete`, `storage.grant`, `storage.revoke`. The details record the
bucket, key or prefix, and level.

**Cache purge.** After an overwrite, move or delete, purge the file's URL on
`assets.sedaia-designs.org`. This needs a zone token with Cache Purge, stored
as the Worker secret `CLOUDFLARE_PURGE_TOKEN`.

<a id="uploads"></a>

## 7. Uploads

Files go straight from the browser to R2 with presigned PUT URLs, so their
bytes never pass through the Worker and its 128 MB memory limit doesn't apply.

1. `POST /uploads` with `{ key, size, contentType, overwrite }`. The Worker:
    - checks access (`write`, or `delete` when `overwrite`);
    - refuses an existing key unless `overwrite`, and a missing one if it is;
    - checks the file type against the allowlist below and any quota;
    - stores a `storage_uploads` row and signs a PUT URL with
      [`aws4fetch`](https://github.com/mhart/aws4fetch) for that one key,
      with the content type and length signed in, expiring in 10 minutes.
2. The browser PUTs the file.
3. `POST /uploads/{id}/finish`. The Worker `head()`s the object, checks the
   size and type match, writes `storage_objects` and the audit entry in one
   transaction, and deletes the upload row. A mismatch deletes the object and
   answers `422`.

A cleanup job (a Worker cron trigger) deletes expired upload rows and any
objects they left without a `storage_objects` row.

**File types.** Everything here is served from our own domain, so a
user-uploaded HTML, SVG or JavaScript file could be used for phishing or
script injection on `assets.sedaia-designs.org`. The Worker accepts only an
allowlist of extensions and matching content types (images, video, archives,
`.blend`, PDF, fonts). SVG stays out unless [open question 3](#open) says
otherwise.

**New secrets:**

- `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`: an R2 API token limited to
  this bucket, object read and write.
- `R2_ACCOUNT_ID`, as a plain var.
- A CORS rule on the bucket allowing `PUT` from `https://admin.sedaia-designs.org`
  (and the local dev origin).

Dev values go in `.env.example`, as with `COOKIE_SECRET`.

<a id="analytics"></a>

## 8. Analytics

- **Bucket level (root only).** The Worker queries
  `api.cloudflare.com/client/v4/graphql` for storage size, object count and
  operation counts (Class A and B, by status) over a chosen range, and caches
  the answer for a few minutes. It needs an API token with Account Analytics:
  Read as the secret `CLOUDFLARE_ANALYTICS_TOKEN`; the browser never sees it.
- **User and folder level.** Cloudflare's R2 analytics only break figures down
  by bucket, so these come from our own data:
    - storage used: totals over `storage_objects` by `uploaded_by`, or by prefix;
    - downloads: counted by the `/v1` download routes, which already pass
      through the Worker before redirecting. That counting belongs with the
      catalog work and is out of scope here.

<a id="panel"></a>

## 9. Admin panel

New pages under `/dashboard` (the `Protected` layout's route in `src/router.ts`) in
`apps/sedaia-admin` (SolidJS 2):

- **Files.** A folder browser rooted at `/roots`, with breadcrumbs, upload
  (drag and drop, with progress from the PUT), file details, move and delete.
  Buttons the user's level doesn't allow are hidden. The server enforces
  regardless.
- **Folder access.** On folders the user manages: who has which level, with
  grant, change and revoke. Each change asks for a passkey step-up.
- **User storage.** On each user's management page: their grants and usage.
- **Storage analytics.** Root only: bucket charts.

<a id="groups"></a>

## 10. Adding groups later

What keeps groups a small change:

- Grants say only "this grantee holds this level on this folder", and levels
  only add up. Group grants fit the same rule.
- Only `resolveGrants` reads `storage_grants`. Everything else works on the
  `{ bucket, prefix, level }[]` it returns.

The later change is then:

1. Tables `admin.groups` and `admin.group_members (group_id, user_id)`.
2. In `storage_grants`: make `user_id` nullable, add
   `group_id uuid REFERENCES admin.groups(id) ON DELETE CASCADE`, add
   `CHECK (num_nonnulls(user_id, group_id) = 1)`, and replace the unique
   constraint with one per grantee type.
3. `resolveGrants` adds the grants of the user's groups to their own.
4. The panel gets group pages and can pick a group as a grantee.

No route, check or listing code changes.

<a id="order"></a>

## 11. Build order

Each step ends in a commit, with tests. Progress is marked on each step.

1. Migration 019 and the `ASSETS_BUCKET` binding (if the catalog work hasn't
   added it yet). **Migration done (2026-11-25).** The binding isn't in
   `wrangler.jsonc` yet.
2. `access.ts`: key normalization, `resolveGrants`, effective level, with unit
   tests for prefix edge cases (`users/al/` vs `users/alice/`, `..`, Unicode).
   **Done (2026-11-25)**, with `access.test.ts`.
3. Read routes: `/roots`, `/list`, `/object`.
   **Scaffolded (2026-11-25):** the routes exist in `v2/admin/storage/` and are
   mounted. Each one validates its request, checks access, sets up its audit
   entry and looks up any user or row it names (`request.ts`, `sql.ts`), then
   answers `501` where its R2 or database work starts. `/roots` is done, and so
   is the ancestor-folder case of `/list`.
4. Grant routes, and a home folder grant on user creation.
   **Grant routes done (2026-11-25).** Nobody can change or revoke their own
   grants, and root can't be a grantee. The home folder grant waits on user
   creation and [open question 1](#open).
5. Uploads: secrets, presigning, finish, cleanup cron.
   **Routes scaffolded (2026-11-25)**, as in step 3. Secrets and the cron aren't
   set up.
6. Delete, move and cache purge.
   **Routes scaffolded (2026-11-25)**, as in step 3, with
   `requireDangerConfirmed()` on `DELETE /object`. The purge isn't written.
7. Panel: file browser, then folder access, then user storage. **Not started.**
8. Usage, then bucket analytics. **Routes scaffolded (2026-11-25)**, as in
   step 3.

<a id="open"></a>

## 12. Open questions

1. **Home folder name.** `users/<username>/` gives readable public URLs, but
   breaks if usernames can ever change. `users/<id>/` is stable, but puts a UUID
   in every URL.
2. **Sharing.** Should users get `manage` on their home folder, so they can
   share it with other users, or only `delete`, leaving sharing to
   sudoers and root?
3. **SVG uploads.** Allow them, served with `Content-Disposition: attachment`
   or sanitized, or keep them out?
4. **Quotas.** Per-user storage limits now, later, or never?
