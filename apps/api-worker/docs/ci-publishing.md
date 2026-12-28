# Publishing releases from CI

A project's Forgejo repository can send its builds to the Sedaia API from a Forgejo Actions workflow, without a person signed in to the admin panel. This guide sets that up: create a key, save it in the repository, and run `scripts/ci-publish.mjs` from a workflow.

The script talks to the `/v2/ci` routes, which are documented route by route in the API v2 reference (`https://docs.sedaia-designs.org/api/v2/`, from `openapi-v2.json`), for a workflow that calls them without the script. A person still reviews the result in the panel's release list, where CI releases carry a `CI · <key name>` badge.

## Keys and scopes

A **key** is a credential that belongs to one release project. It is not tied to a person, so it keeps working when the person who created it leaves. Its token looks like `sedaia_ci_<lookup>_<secret>` and is shown once, when the key is created.

Each key has a scope:

| Scope     | The key may                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `draft`   | Create drafts, set their changelog, upload and verify build files. A person publishes what it sends. |
| `publish` | Everything `draft` may, and publish the drafts the key itself created.                               |

Other rules that apply to every key:

- A key can read and change only the releases it created itself, never one a person made or another key sent. A person can still edit a CI draft in the panel, and the key can keep updating it until it is published.
- CI never sets Latest, Recommended or any other label. `publish` only publishes. A person sets labels in the panel.
- A key may be limited to some of the project's branches. With none selected it may write every branch.
- A key expires: 90 days by default, 365 at most. The panel flags keys that expire within 14 days.
- Revoking or expiring a key takes effect on the next request. A revoked key's drafts stay as they are, and a person can publish or delete them.

## Create a key

Anyone who manages the project (and every sudoer) can create keys.

1. Open the project's **Settings** page from the Release Projects list, and find **CI keys**.
2. Choose **New key**, then enter a name (for example `Forgejo`), the scope, the branches it may write and the days until it expires. The panel asks for your passkey first.
3. Choose **Create key**. The dialog shows the token once, with a **Copy token** button. It cannot be read again, so copy it now.
4. The **Repository setup** block under it lists what to add in Forgejo, each with its own Copy button:
    - the secret name, `SEDAIA_CI_KEY`
    - the variables `SEDAIA_API_URL` (the API's address) and `SEDAIA_PROJECT` (the project's slug)
    - a manifest template: the key's first allowed branch, empty `version` and `changelog`, and one entry for each build of the project's latest release, with its name and file name

You can open the setup block again later with **Setup** on the key's row. It never holds the token.

## Add the secret and variables in Forgejo

In the repository's **Settings → Actions**:

| Kind     | Name             | Value                                    |
| -------- | ---------------- | ---------------------------------------- |
| Secret   | `SEDAIA_CI_KEY`  | The token, `sedaia_ci_<lookup>_<secret>` |
| Variable | `SEDAIA_API_URL` | The value from the setup block           |
| Variable | `SEDAIA_PROJECT` | The project's slug from the setup block  |

A repository or organization secret both work. Never commit the token or print it in a workflow.

## The script

`scripts/ci-publish.mjs` is plain Node (a current LTS release) with no dependencies. Copy it into the repository, for example to `ci/ci-publish.mjs`, or fetch it in the workflow. It runs these steps and stops at the first failure:

1. `GET /v2/ci/whoami`: a bad key fails here, before anything is sent. The script checks that `SEDAIA_PROJECT` is the key's project and that the manifest's branch is one the key may write. It warns about a build name the project's latest release doesn't have.
2. `POST /v2/ci/releases` with the manifest and an `Idempotency-Key`. The API creates the draft and answers an upload for each build that has no verified file.
3. `PUT` of each file to its upload URL.
4. `POST /v2/ci/releases/{id}/builds/{buildId}/upload/finish` for each upload, so the API checks the size and SHA-256.
5. Only when `--publish` (or `SEDAIA_PUBLISH=true`) is given **and** the key's scope is `publish`: `POST /v2/ci/releases/{id}/publish`. With a `draft` key the script says so and leaves the draft for a person.

Run it with `node ci/ci-publish.mjs --help` for the options.

### Inputs

| Input                     | Meaning                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `SEDAIA_CI_KEY`           | The token.                                                                                                                                  |
| `SEDAIA_API_URL`          | The API's address.                                                                                                                          |
| `SEDAIA_PROJECT`          | The project's slug.                                                                                                                         |
| `--manifest <file>`       | The manifest JSON. Defaults to `ci-manifest.json`.                                                                                          |
| `--changelog <file>`      | Read the changelog from this file (for example the version's block of `CHANGELOG.md`) instead of the manifest's `changelog`.                |
| `--version <version>`     | Replace the manifest's `version`.                                                                                                           |
| `--idempotency-key <key>` | Defaults to `SEDAIA_IDEMPOTENCY_KEY`, else `<repository>@<tag>` from `GITHUB_REPOSITORY` and `GITHUB_REF_NAME`, which Forgejo Actions sets. |
| `--publish`               | Publish after uploading. Also `SEDAIA_PUBLISH=true`.                                                                                        |

### The manifest

The manifest is the setup block's manifest template with one addition, each build's local `path`:

```json
{
    "branch": "beta",
    "version": "1.2.0",
    "changelog": "## Added\n\n- A new thing",
    "builds": [
        {
            "name": "Pack",
            "fileName": "Example.Pack.blend",
            "contentType": "application/x-blender",
            "path": "dist/Example.Pack.blend"
        }
    ]
}
```

- `name` is the build's key in the project, and must be one of the names the template lists. `fileName` is the name the file is stored and downloaded as.
- `path` is read relative to the manifest's folder. The script computes each file's `size` and `sha256` itself, so leave them out.
- `contentType` defaults to `application/octet-stream`. The API accepts only a fixed list of types and answers `invalid_request` for others.
- `version` is a full version such as `1.2.0` or `1.0.0-beta.3`, with or without the branch's prefix (`B1.2.0`). A tag like `v1.2.0` is refused, so strip the `v` first.
- `notes` (optional) holds release notes.

### Retries and safety

- The script retries network errors and 5xx answers up to three times with a growing wait, and a 429 after its `Retry-After`. It never retries another 4xx. The release `POST` is retried with the same `Idempotency-Key`.
- Re-running a failed job is safe. The key's release for that branch and version is looked up again: a draft is answered again and only builds that are not yet verified get an upload URL. If the release is already published or scheduled, or a person or another key owns that version, the API answers `release_exists`.
- The log holds build names, sizes and statuses only. The script never prints the token, the `Authorization` header or the upload URLs, which are presigned. Keep it that way in your own workflow steps.
- On failure it exits with a non-zero code and prints the API's error code and message.

## Example workflow

`.forgejo/workflows/release.yml`, run when a version tag is pushed. It builds, writes the manifest and runs the script. Replace the build step with your own, and keep the manifest's build names the ones the setup block lists.

```yaml
name: Release

on:
    push:
        tags:
            - 'v*'

jobs:
    publish:
        runs-on: docker
        steps:
            - uses: actions/checkout@v4

            - uses: actions/setup-node@v4
              with:
                  node-version: lts/*

            - name: Build
              run: ./build.sh # writes dist/Example.Pack.blend

            - name: Write the manifest
              env:
                  TAG: ${{ github.ref_name }}
              run: |
                  node -e '
                    const version = process.env.TAG.replace(/^v/, "");
                    const manifest = {
                      branch: "beta",
                      version,
                      builds: [
                        {
                          name: "Pack",
                          fileName: "Example.Pack." + version + ".blend",
                          contentType: "application/x-blender",
                          path: "dist/Example.Pack.blend",
                        },
                      ],
                    };
                    require("fs").writeFileSync("ci-manifest.json", JSON.stringify(manifest));
                  '

            - name: Publish
              env:
                  SEDAIA_CI_KEY: ${{ secrets.SEDAIA_CI_KEY }}
                  SEDAIA_API_URL: ${{ vars.SEDAIA_API_URL }}
                  SEDAIA_PROJECT: ${{ vars.SEDAIA_PROJECT }}
              run: |
                  node ci/ci-publish.mjs \
                    --manifest ci-manifest.json \
                    --changelog CHANGELOG.md \
                    --publish
```

Here `--changelog CHANGELOG.md` sends the whole file. To send one version's block, extract it into a file in an earlier step and pass that file. Drop `--publish` for a `draft` key, or when a person should publish.

Forgejo Actions sets `GITHUB_REPOSITORY` and `GITHUB_REF_NAME`, so the idempotency key is `owner/repository@v1.2.0` without any extra input.

## Rotate and revoke a key

To rotate a key:

1. Create a new key with the same scope and branches.
2. Replace the `SEDAIA_CI_KEY` secret in Forgejo.
3. Check the old key's **Last used** in the CI keys table, and revoke it once nothing uses it.

To revoke a key, choose **Revoke** on its row and confirm. It takes effect on the next request. Revoked and expired keys stay in the table, dimmed, and can't be revived. If a token leaks, revoke it at once.

## Troubleshooting

The script prints `error <code>: <message>`, where the code is the API's.

| Code                                               | Status | Meaning and fix                                                                                                                                                                                                                  |
| -------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid_key`                                      | 401    | Every key refusal is this one answer: no or malformed token, an unknown key, a wrong secret, a revoked or expired key, or too low a scope (publishing with a `draft` key). Check the secret, then the key's status in the panel. |
| `rate_limited` (script)                            | 429    | Too many requests for the key (60 a minute), or too many failed key checks from the runner's address (10 a minute). The script waits `Retry-After` and retries; if it still fails, wait a minute and re-run.                     |
| `branch_not_allowed`                               | 403    | The manifest's branch isn't one of the key's branches. Change the manifest, or create a key for that branch.                                                                                                                     |
| `project_mismatch` (script)                        | none   | `SEDAIA_PROJECT` is not the key's project. Use the slug from the setup block.                                                                                                                                                    |
| `release_exists`                                   | 409    | That version already exists and isn't this key's draft: a person or another key made it, or this key's release is already published or scheduled. Use a new version.                                                             |
| `not_found`                                        | 404    | The release isn't one of this key's, or its project is gone.                                                                                                                                                                     |
| `invalid_request`                                  | 400    | The manifest or a header is wrong: a missing `Idempotency-Key`, an unknown branch, a version that isn't full semver, a file type the API doesn't accept. The message says which field.                                           |
| `not_publishable`                                  | 409    | A build has no verified file yet. The message lists the builds; re-run the job.                                                                                                                                                  |
| `conflict`, `stale_row`                            | 409    | The release changed while the job ran (a person edited the draft, another request is publishing it) or a CDN path is already taken. Re-run the job; if it repeats, change the version or the file name.                          |
| `size_mismatch`, `hash_mismatch`, `object_missing` | 422    | The file in storage isn't the one the manifest declared, or never arrived. The API discards that upload, so re-run the job and it uploads the build again. If it repeats, the file changed between hashing and uploading.        |
| `r2_error`                                         | 502    | The storage service failed. The script retries; if it still fails, re-run later.                                                                                                                                                 |
| `internal_error`                                   | 500    | An unexpected error. Re-run; report it if it repeats.                                                                                                                                                                            |
| `upload_failed` (script)                           | none   | The storage service refused the file `PUT`, often because its URL expired. Re-run the job to get fresh URLs.                                                                                                                     |
| `network_error` (script)                           | none   | The API or the storage service couldn't be reached after the retries.                                                                                                                                                            |
| `bad_input` (script)                               | none   | The manifest or a build file can't be read.                                                                                                                                                                                      |

A failed run leaves the draft in the panel. Re-running the same job with the same idempotency key picks it up again; delete the draft in the panel to start over.
