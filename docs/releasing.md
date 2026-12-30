# Releasing the Workers

CI deploys a Cloudflare Worker when its version is bumped. A Worker's version is the `version` in its `package.json`; merging a change to `main` without a bump deploys nothing.

| Worker             | Project                      | Version |
| ------------------ | ---------------------------- | ------- |
| `sedaia-api`       | `services/api-worker`        | `2.0.0` |
| `sedaia-admin`     | `frontends/sedaia-admin`     | `1.0.0` |
| `sedaia-business`  | `frontends/business-svelte`  | `1.0.0` |
| `sedaia-portfolio` | `frontends/portfolio-svelte` | `1.0.0` |
| `sedaia-docs`      | `frontends/docs`             | `1.0.0` |
| `sedaia-uptime`    | `services/uptime-worker`     | `0.1.0` |
| `sedaia-backup`    | `services/backup-worker`     | `0.1.0` |

The versions above are the starting ones; `package.json` is the source of truth. The API's major version follows the API version it serves, and the sites that use `/v2` started at `1.0.0`. The docs site started at `1.0.0` with its move to Cloudflare. The portfolio kept `1.0.0` from its Vercel days.

## How to release

1. In the pull request, raise the Worker's `version` following semver: a patch for fixes, a minor for features, a major for breaking changes. For the Rust Workers, raise `version` in `Cargo.toml` to match.
2. CI's **Check version bumps** step lists the releases the pull request will make. It warns about every Worker the pull request affects (its own files, or a package it uses, such as `@sedaia/ui`) that keeps its version: merged that way, the change waits for a later bump. It fails a version that isn't semver or goes down.
3. Merge. On the push to `main`, after every check passes, CI runs `scripts/ci/deploy-releases.mjs`. It deploys each Worker whose version differs from the tag on its live deployment, API first, and tags the deploy `v<version>` with the commit in its message. After deploying the API it runs the smoke check.

A release that fails, or is held back, is tried again on every later push to `main` until it deploys, because the live tag still differs. Fix the cause and push; no second bump is needed.

## Held back: pending migrations

`sedaia-api` isn't deployed while a migration is pending, a file in `database/` that isn't in `productionLedger` (`database/production-ledger.mjs`). The job fails with the pending file's name, and the other Workers still deploy. Apply the migration to production, add it to `productionLedger`, and push: that push deploys the API. Check locally with `node database/pending-migrations.mjs`.

## Deploying by hand

`npx nx run <project>:deploy` still works, for a hotfix or a first deploy, but it deploys without a version tag. CI then redeploys that Worker on the next push to `main`, from `main`, and tags it. Roll back with `npx wrangler rollback` in the Worker's directory.

## CI secrets

The Forgejo repository needs two Actions secrets:

- `CLOUDFLARE_ACCOUNT_ID`: the account's ID.
- `CLOUDFLARE_API_TOKEN`: an API token made from the **Edit Cloudflare Workers** template, scoped to the account and all of its zones (the Workers' custom domains are on `sedaia-designs.org` and `sakura-sedaia.com`), with **Account → Containers → Edit** and **Account → Hyperdrive → Read** added (for `sedaia-backup`'s container and `sedaia-api`'s Hyperdrive binding).

The runner needs a Docker daemon to deploy `sedaia-backup`, which builds its container image on every deploy. Without one, that release fails and the others go ahead.
