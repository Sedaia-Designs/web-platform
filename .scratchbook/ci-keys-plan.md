# CI Keys Plan

Create, enroll and revoke API keys from `apps/sedaia-admin`, so that a project's Forgejo Actions
workflow can send its artifacts to the right release fields through `/v2` without a session. The
panel coordinates the setup: it issues the key and gives the repository everything it needs to
know about where its builds go. This turns the release plan's
[CI publishing](release-management-plan.md#later) item into routes, and makes it simple to set up
CI for an existing project or a new one.

Written 2026-12-13.

## Contents

1. [Decisions made](#decisions)
2. [Concepts](#concepts)
3. [Schema](#schema)
4. [Keys](#keys)
5. [Project managers](#managers)
6. [Admin routes](#admin-routes)
7. [CI routes](#ci-routes)
8. [Admin panel](#panel)
9. [Workflow side](#workflow)
10. [Audit, limits and safety](#safety)
11. [Build order](#order)
12. [Later](#later)

<a id="decisions"></a>

## 1. Decisions made

| Question          | Decision (2026-12-13)                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Credential kind   | Static API keys. Repositories are on a private Forgejo instance, so GitHub OIDC is not an option. Each key is a bearer secret, shown once and stored in Forgejo as an Actions secret.                                           |
| What a key may do | Set for each key: `draft` (create drafts, write their changelog, upload and verify build files) or `publish` (all of `draft`, plus publish the drafts the key created). A person still publishes anything a `draft` key sends.  |
| Panel scope       | Credentials only. Projects are still created on the existing Release Projects page; keys are a section of a project's settings. No onboarding wizard.                                                                           |
| Who manages keys  | Any user with **manage** on the project. Root and sudoers manage every project. Creating and revoking keys needs a passkey step-up (`requireElevated()`), and both are audited.                                                 |
| Expiry            | Required. 90 days by default, 365 days at most.                                                                                                                                                                                 |
| Labels from CI    | None. A `publish` key only publishes. Latest is applied automatically by a cron job that is still pending (not part of this plan); Recommended and the other labels are only ever set by a person.                              |
| Release editing   | Manage on the project now gates release writes in the panel too, not only keys (see [Project managers](#managers)).                                                                                                             |
| Enroll            | Enrollment means the panel coordinates the setup: it issues the key and tells the repository its project, branches and build slots, so the workflow publishes to the right fields. There is no pending state that blocks a key. |

<a id="concepts"></a>

## 2. Concepts

- **Key**: a credential that belongs to exactly one release project. It is not tied to a user, so
  it outlives the person who created it (`created_by` is kept for the audit trail and becomes
  `NULL` if that account is deleted).
- **Create**: a manager mints a key with a name, a scope, an expiry and optionally the branches it
  may write. The panel shows the secret once.
- **Enroll**: after creating a key, the panel shows a **repository setup** block: the secret and
  variables to add in Forgejo, and a manifest template filled in from the project (its branches and
  prefixes, the build names and file-name template of its latest release). `GET /v2/ci/whoami`
  answers the same target information, so a workflow can check its key and read where its builds go
  without hard-coding them. A key that has never been used shows as **unused**, which is only
  informational.
- **Revoke**: takes effect on the next request; there is no cache to wait for. Revoked and expired
  keys stay listed (dimmed) for the audit trail and can't be revived.
- **Rotate**: create a new key, update the Forgejo secret, check "last used" on the old key, then
  revoke the old key. No dedicated endpoint.
- **Owned releases**: a release records the key that created it. A key can change and publish only
  its own drafts, never a release a person made or another key sent. A person can edit a CI draft
  like any other release, and the key can keep updating it until it is published.

<a id="schema"></a>

## 3. Schema

New migration `database/018_ci_keys.sql`. It must be added to the
[production cutover plan](production-cutover-plan.md) list.

```sql
CREATE TABLE admin.release_project_managers (
    project_id uuid NOT NULL REFERENCES release_projects (id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES admin.users (id) ON DELETE CASCADE,
    granted_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, user_id)
);

CREATE TYPE admin.api_key_scope AS ENUM ('draft', 'publish');

CREATE TABLE admin.api_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The public part of the token, used for lookup: 12 lowercase base32 characters.
    lookup text NOT NULL UNIQUE CHECK (lookup ~ '^[a-z2-7]{12}$'),
    secret_hash bytea NOT NULL CHECK (octet_length(secret_hash) = 32),
    project_id uuid NOT NULL REFERENCES release_projects (id) ON DELETE CASCADE,
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 64),
    scope admin.api_key_scope NOT NULL,
    -- Empty: every branch of the project. Otherwise branch keys it may write.
    branches text[] NOT NULL DEFAULT '{}',
    created_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    last_used_at timestamptz,
    last_used_ip inet,
    revoked_at timestamptz,
    revoked_by uuid REFERENCES admin.users (id) ON DELETE SET NULL,
    CONSTRAINT api_keys_expires_after_creation CHECK (expires_at > created_at),
    UNIQUE (project_id, name)
);
CREATE INDEX api_keys_project_id ON admin.api_keys (project_id);

ALTER TABLE admin.audit_log
    ADD COLUMN api_key_id uuid REFERENCES admin.api_keys (id) ON DELETE SET NULL;

ALTER TABLE releases
    ADD COLUMN created_by_api_key uuid REFERENCES admin.api_keys (id) ON DELETE SET NULL;
```

Grant the `HYPERDRIVE_ADMIN` role what it needs on the new tables, as 016 does. Add an unused key, a
used key and a revoked key to the dev seed, and run `reset-dev-db` at the end of the schema step.

<a id="keys"></a>

## 4. Keys

- **Format**: `sedaia_ci_<lookup>_<secret>`. `lookup` is 12 base32 characters (60 bits) and
  `secret` is 32 random bytes as base64url. The fixed prefix lets secret scanners and log filters
  find leaked keys.
- **Storage**: SHA-256 of the whole token, as `hashToken` in `lib/tokens.ts` already does for
  sessions. The secret is high-entropy, so a slow hash adds nothing. Comparison is constant-time
  (`lib/timing.ts`).
- **Verification** (`requireApiKey(scope)` middleware in `v2/ci/lib`): parse
  `Authorization: Bearer`, look the row up by `lookup`, compare hashes, then refuse if the key is
  revoked or expired, or if the scope is too low.
  Every refusal answers the same `401 invalid_key`, so the answer never tells an attacker whether a
  key exists. Update `last_used_at`/`last_used_ip` at most once a minute.
- **Expiry**: required. The default is 90 days and the maximum 365 days. The panel flags keys that
  expire within 14 days.

<a id="managers"></a>

## 5. Project managers

Per-project permissions don't exist yet: sudoers create and edit projects, and any signed-in user
can edit releases. This plan adds a manage grant per project and uses it for keys and for release
writes:

- `canManageProject(session, projectId)`: true for root and sudoer, otherwise true when a
  `release_project_managers` row exists.
- Only sudoers and root add or remove managers. This follows the storage-grants rule that nobody
  changes their own access.
- Release writes (create, edit, labels, builds, uploads, publish, delete, restore and listings) need
  manage on the release's project. Reads stay open to any session, so everyone can still see the
  catalog. Creating and editing projects stays sudoer-only. The panel hides write actions from users
  who don't manage the project.
- Before this goes live, add the existing non-sudoer users who edit releases as managers of their
  projects, or they lose write access.

<a id="admin-routes"></a>

## 6. Admin routes

The admin routes live under `/v2/admin/releases/projects/{slug}`, with a session required. Shared
response types go in `@sedaia/types`, because the panel consumes them.

| Route                         | Guard            | Does                                                                                                                                                          |
| ----------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /managers`               | manage           | Lists managers.                                                                                                                                               |
| `PUT /managers/{username}`    | sudoer, elevated | Adds a manager. Audited as `release_project.manager_add`.                                                                                                     |
| `DELETE /managers/{username}` | sudoer, elevated | Removes a manager. Audited as `release_project.manager_remove`.                                                                                               |
| `GET /keys`                   | manage           | Lists keys with status (`unused`, `active`, `expiring`, `expired` or `revoked`), scope, branches, creator, last use. Never returns the hash.                  |
| `POST /keys`                  | manage, elevated | `{ name, scope, branches?, expiresInDays }`. Answers the key row, the setup block and `token`, the only time the secret is sent. Audited as `api_key.create`. |
| `POST /keys/{id}/revoke`      | manage, elevated | Idempotent. Audited as `api_key.revoke`.                                                                                                                      |

<a id="ci-routes"></a>

## 7. CI routes

The CI routes live under `/v2/ci`, a separate Hono router mounted beside `/v2/admin`. It has no
cookies and no CORS (CI calls aren't made from browsers), and it shares the release body limit.

Before this step, `releases/` gets an actor-agnostic service layer. Draft creation, upload
start/finish and publish move out of the route handlers into functions that take an `Actor`
(`{ kind: 'user', session }` or `{ kind: 'key', key }`). Both routers call those functions, so CI
never takes a second path through the publish logic.

| Route                                                | Scope     | Does                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /whoami`                                        | any       | Answers the key's name, scope and expiry, and the publish target: project slug, allowed branches and their prefixes, and the build names and file-name template of the project's latest release.                                                                                                                                           |
| `POST /releases`                                     | `draft`   | Manifest `{ branch, version, changelog, notes?, builds: [{ name, fileName, size, contentType, sha256 }] }` with an `Idempotency-Key` header. Creates the draft and its builds, or returns the key's existing draft for that branch and version, and answers presigned upload URLs. 409 `release_exists` if someone else owns that version. |
| `PUT /releases/{id}`                                 | `draft`   | Replaces changelog, notes and the build list of the key's own draft.                                                                                                                                                                                                                                                                       |
| `POST /releases/{id}/builds/{buildId}/upload/finish` | `draft`   | The same checks as the panel (size, SHA-256).                                                                                                                                                                                                                                                                                              |
| `POST /releases/{id}/publish`                        | `publish` | No body. Publishes the key's own draft once every build is verified. It never sets labels.                                                                                                                                                                                                                                                 |
| `GET /releases/{id}`                                 | `draft`   | State, so a re-run workflow can resume.                                                                                                                                                                                                                                                                                                    |

The branch must be in the key's `branches` if that list isn't empty. Versions follow the
full-semver rules the panel uses.

<a id="panel"></a>

## 8. Admin panel

`ProjectSettings.tsx` gets two sections, shown to users who manage the project:

- **CI keys**: a table of name, scope, branches, status, created by, last used and expires, with a
  **New key** dialog (name, scope, branches, expiry). The step-up runs first. The dialog then shows
  the token once with a copy button, and the repository setup block: the `SEDAIA_CI_KEY` secret,
  the `SEDAIA_API_URL` and `SEDAIA_PROJECT` variables, and a manifest template for the project. The
  setup block (without the token) stays available on each key afterwards. Each live key has a
  **Revoke** action behind a confirmation that names the key.
- **Managers** (sudoer and root): a list, an add-by-username field and remove buttons.

The release list marks releases sent by CI with the key's name, and shows "draft from CI, awaiting
publish" for `draft`-scope keys.

<a id="workflow"></a>

## 9. Workflow side

`docs/ci-publishing.md` gives the steps for a project repository:

1. Create the key in the panel and save the token as the repository (or organization) Actions
   secret `SEDAIA_CI_KEY` in Forgejo.
2. In the workflow, run `whoami` first, so a bad key fails fast, and use its answer to check the
   branch and build names before uploading anything.
3. Build, hash the files, `POST /releases` with the `CHANGELOG.md` block as-is and
   `Idempotency-Key: <repo>@<tag>`, `PUT` each file to its URL, finish each upload, and publish if
   the key allows it. Latest follows automatically once its cron job exists.

The guide includes an example Forgejo Actions job and a small dependency-free Node script that does
step 3. The [archived release publishing plan](archive/docs/plans/release-publishing.md)'s response
contract (retry with the same idempotency key, never log URLs or tokens) still applies.

<a id="safety"></a>

## 10. Audit, limits and safety

- Every CI write is audited with `api_key_id` set and `user_id` `NULL`. The audit `username` is
  `ci:<project>/<key name>`, so existing audit views still read well.
- Each key is rate-limited, along with each IP for failed key checks. Repeated `401`s from one IP
  are audited as `api_key.denied` without the token.
- Tokens never reach logs. The error handler and audit details strip the `Authorization` header.
- A revoked key's drafts stay as they are; a person can publish or delete them.

<a id="order"></a>

## 11. Build order

1. **Schema**: `018_ci_keys.sql`, grants, dev seed rows, `reset-dev-db`, a cutover plan entry.
2. **Project managers**: `canManageProject`, the managers routes, manage checks on every release
   write route, tests.
3. **Key library**: mint, parse, hash, `requireApiKey`, per-key rate limit, last-used updates, unit
   tests.
4. **Key admin routes**: list, create, revoke, the setup block; shared types in `@sedaia/types`;
   tests.
5. **Release service extraction**: move draft, upload and publish logic behind `Actor` without
   changing behaviour; the existing release tests must pass untouched.
6. **CI routes**: `/v2/ci` router, manifest, idempotency, ownership and branch checks, tests, and a
   `ci.flow.db.test.ts` that runs the whole flow with a real key against the dev database.
7. **Panel**: the CI keys (with the setup block) and Managers sections, write actions hidden from
   non-managers, the CI marker in the release list, Vitest specs.
8. **Docs**: `docs/ci-publishing.md` with the Forgejo workflow and script; link it from the api-worker
   README.

<a id="later"></a>

## 12. Later

- **Forgejo OIDC**: if the Forgejo version in use issues Actions ID tokens, add a second credential
  kind that trusts a repository and ref instead of a stored secret. Check the instance's version
  before planning it.
- **Automatic Latest**: the cron job that applies Latest. Until it exists, a person sets Latest on
  CI-published releases.
- Finer per-project levels (read, write, manage) if the single manage grant isn't enough.
- Keys for other areas (renders, storage), using the same table with a wider scope enum.
