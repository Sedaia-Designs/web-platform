# Automated migration validation plan

## Current state

`001` and `002` create the legacy content and project tables. `003` is a one-time
conversion from the former shared plugin table and requires that table to exist.
`004`/`005` define and seed the SACR catalog; `006`/`007` do the same for Blender
Development. The seed files contain transaction commands and upserts. The import
scripts in `apps/business/scripts` also create legacy tables before importing.
There is no migration ledger or automated SQL validation yet.

## Implementation sequence

1. **Establish the baseline.** Add a `database:validate-migrations` Nx target
   for this data directory. Add a small migration runner that reads numbered
   SQL files in order and records filename and checksum in a `schema_migrations`
   table. Mark already applied production files as a reviewed baseline before
   enabling production execution. Treat `003` as a documented legacy conversion,
   not part of fresh-database replay. Keep catalog seeds separate from schema
   changes so changing published data does not rewrite an applied migration.
2. **Validate locally.** Run the baseline and every new migration against a
   disposable Postgres database, then query both public catalog views. Assert
   SACR has 38 releases and 89 artifacts and Blender Development has 12
   artifacts, with expected branch groups and unique CDN paths. Test the
   transition from a copy of the current production schema as well as a fresh
   schema. Reject changed checksums for applied migrations and duplicate
   migration numbers. Keep secrets out of logs.
3. **Validate pull requests on Neon branches.** On changes to `database/**`
   or database-reading API code, create an isolated Neon branch for the PR,
   preferably from a protected production branch or a schema-only branch if
   production data must not be copied. Supply that branch's connection string
   only to the validation job, run `npx nx run database:validate-migrations`,
   then delete the Neon branch when the PR closes. Store the Neon API key in
   GitHub Actions secrets with only the permissions required for branch
   management. Make the validation job a required PR check after it proves
   reliable.
4. **Gate production application.** After a PR merges, run the same migration
   runner against production through a separately approved deployment job.
   Verify checksums and current catalog counts before and after. Apply schema
   changes before deploying API code that depends on them. Keep the existing
   manual API deployment workflow until this sequence is exercised end to end.

## Acceptance criteria

- A malformed view or seed fails the PR check before production is touched.
- A migration passes on both an empty database and a branch of the current
  production schema; the legacy-only `003` path has its own fixture.
- Re-running validation does not duplicate rows, and editing an applied
  migration fails on checksum mismatch.
- Every PR branch is cleaned up after closure; production credentials are
  unavailable to PR jobs.
- Production deployment reports the exact migration IDs and catalog counts.

Neon describes the [database branching workflow](https://neon.com/docs/get-started-with-neon/workflow-primer)
and a [GitHub Actions preview branch pattern](https://neon.com/blog/branching-with-preview-environments).
