# Project release publishing plan

## Goal

Each Sakura Character Rig and Blender Development repository builds its own
release archives, drafts release metadata, and asks the Sedaia API to publish
them. The API authenticates the source repository, controls R2 upload access,
verifies the artifacts, and records the release in Neon. The workflow reports
the API's result in its run summary and fails when publishing fails.

## Workflow in each project repository

1. Trigger on a reviewed release tag or manual `workflow_dispatch` initially.
   Build the archive using that project's existing release task, then compute
   filename, byte count, and SHA-256. Draft a JSON manifest with project,
   branch, version, release notes, build key where applicable, source repo,
   commit SHA, and workflow run ID.
2. Use a protected GitHub environment for the publish job. Each repository
   has its own API credential, stored as an environment secret. Send it as a
   bearer token over HTTPS; do not put credentials in the manifest or logs.
3. `POST /v1/releases` with the manifest and an idempotency key derived from
   repository, commit, and version. The API validates the credential and its
   allowed project, checks metadata and collisions, and returns a release ID,
   computed R2 object key(s), and short-lived presigned upload URL(s).
4. Upload the archive bytes directly to R2 with those URLs. Then
   `POST /v1/releases/{id}/finalize`. Poll `GET /v1/releases/{id}` while the
   API verifies and commits the release. Write the final status, artifact
   paths, and API URLs to the GitHub job summary. Exit nonzero for a failed or
   timed-out release.

## API responsibilities

- Keep a credential record per source repository (credential ID, secret hash,
  allowed project, status, and rotation dates). Compare secrets safely, support
  revocation, and keep R2 and Neon credentials in API-side Secret Manager.
  Restrict release endpoints to HTTPS and rate-limit authentication failures.
  GitHub OIDC can replace static repository credentials later by verifying
  token issuer, audience, repository, ref, and workflow claims.
- Validate allowed branch and version formats. Derive the final CDN key in the
  API; never accept an arbitrary destination path from the caller. SACR may
  contain several builds for one version; Blender Development has one archive
  per version under `downloads/jetbrains/blender-pycharm/<branch>/<major>/`.
- Persist a publish attempt with states `draft`, `uploading`, `verifying`,
  `published`, or `failed`. Use the idempotency key to return the same attempt
  on safe retries. Reject a different artifact for an already published
  project/branch/version/build or R2 key.
- Issue upload URLs for only the proposed object keys and a short expiry.
  Before publishing, verify that each R2 object exists and that its byte count
  and full-file SHA-256 match the manifest. An ETag or object metadata alone
  is not sufficient proof of the full-file SHA-256. If verification may outlast
  an API request, run it in a background job and expose status through `GET`.
- Insert SACR release/build rows or the Blender artifact row in one Neon
  transaction. Read back the public catalog view after commit. Publish only
  when every expected artifact is valid; never silently overwrite an existing
  R2 object. Keep failed uploads unreferenced for a controlled cleanup job.

## Response contract

| Situation                         | HTTP status | Response status           | Workflow action                  |
| --------------------------------- | ----------- | ------------------------- | -------------------------------- |
| New attempt accepted              | `201`       | `uploading`               | Upload files and finalize        |
| Same idempotency key retried      | `200`       | Current state             | Resume or report result          |
| Verification still running        | `202`       | `verifying`               | Poll status URL                  |
| Published successfully            | `200`       | `published`               | Show CDN/API links and succeed   |
| Invalid credential                | `401`       | `rejected`                | Fail without retry               |
| Credential cannot publish project | `403`       | `rejected`                | Fail without retry               |
| Invalid metadata or hash          | `422`       | `failed`                  | Fail with safe error details     |
| Version or object collision       | `409`       | `failed`                  | Fail and request review          |
| Temporary service failure         | `503`       | `failed` or current state | Retry using same idempotency key |

Every response should include a stable `releaseId`, machine-readable code,
human-readable message, and status URL when an attempt exists. Never return
secrets, raw database errors, or signed upload URLs in logs or summaries.

## Rollout

1. Implement API credential lookup, manifest validation, attempt storage, and
   read-only status reporting. Test project isolation and idempotency.
2. Add presigned R2 upload and server-side verification against a disposable
   bucket prefix and Neon branch. Test interrupted uploads, retries, and
   mismatched hashes.
3. Add transactional catalog publishing and public API verification. Test SACR
   multi-build and Blender single-artifact releases.
4. Add the workflow to each project repository, initially manual and protected
   by environment approval. Exercise a non-production release end to end,
   then enable production and optionally tag-triggered publishing.

The archive should not be sent through the API: App Engine standard limits
individual requests to 32 MB. Cloudflare supports [presigned PUT URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
for direct uploads. GitHub [environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments)
can protect the publish job and its repository credential.

## Implementation prompt for this repository

> Implement the release publishing API described in
> `database/plans/release-publishing.md` in the `apps/api` Ktor service. First
> inspect `CLAUDE.md`, the existing `/v1/project` routes, `ProjectDatabase`,
> `SecretManager`, catalog SQL/view definitions, and the App Engine deployment
> workflow. Preserve the public read endpoints and unrelated working-tree edits.
>
> Add authenticated `POST /v1/releases`,
> `POST /v1/releases/{id}/finalize`, and `GET /v1/releases/{id}` endpoints with
> documented JSON contracts and stable error codes. Use a unique credential
> per source repository, stored through Google Secret Manager or a deliberate
> credential registry. Verify token hashes without exposing them in logs,
> bind each credential to one project, support revocation/rotation, and reject
> unauthorized project or path requests. Design the authentication so GitHub
> OIDC can replace static tokens later. Set explicit body limits, timeouts,
> and safe rate limits.
>
> Add a numbered SQL migration for publish attempts, idempotency keys,
> credential references, and any required catalog changes. Keep existing SACR
> and Blender Development history intact. Derive R2 keys on the server from
> validated project/branch/version/build data. Use Google Secret Manager for
> the R2 S3 credentials and Neon connection; document the exact App Engine
> service-account IAM grants, secret names, and deployment configuration.
> Avoid storing production secrets in GitHub, the database, or logs.
>
> Return short-lived R2 presigned PUT URLs for approved object keys. Keep
> archive bytes off App Engine. Verify each uploaded object's exact size and
> full-file SHA-256 before a single Neon transaction publishes the catalog
> rows. Do not use ETag as a universal SHA-256 substitute. Handle multi-build
> SACR releases, single-artifact Blender releases, same-key retries, version
> collisions, interrupted uploads, and stale attempts. Make finalize and
> status safe to retry; use asynchronous verification if the request deadline
> is insufficient. Return `releaseId`, state, machine code, message, status
> URL, and public links when published, following the response table above.
>
> Add focused tests for authentication isolation, validation, idempotency,
> collision handling, object verification, transaction failure, and the
> public catalog response. Run API checks through `npx nx`. Validate against
> a disposable Neon branch and R2 prefix before production. Update API and
> database docs with the final contract and a concrete credential-rotation
> and recovery runbook. Do not deploy, publish, commit, or push unless asked.
