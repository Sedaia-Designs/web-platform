---
name: reset-dev-db
description: Rebuild the local Docker dev database (sedaia-dev-db on 127.0.0.1:5432) from every migration and reseed it with the admin test account, renders and releases, then check it. Use when a migration it already applied has changed ("Changed checksum", or admin routes failing on a missing table or column), which is the normal result of editing the pending migration in place, at the end of a plan that touched database/, or when the user asks to reset or reseed the dev database.
---

# reset-dev-db

The dev container is disposable, so its data can't be migrated forward when an
already-applied migration changes. The runner refuses such a file. That is
expected: schema changes edit the pending migration in place rather than adding
a file (see "Editing or adding a migration" in `database/README.md`), so
follow them with this reset. Never add a migration only to avoid one. This skill
deletes the container's data and rebuilds it from the migrations and the dev
seeds.

It only ever touches the local container. The Nx targets and seed scripts
hardcode `127.0.0.1:5432` or refuse non-local hosts. Never point any of these
steps at Neon or a URL from `.env`.

## 1. Check whether it is stale

```sh
DATABASE_URL=postgresql://sedaia:sedaia_dev@127.0.0.1:5432/sedaia node database/migrate.mjs check
```

- `Changed checksum for <file>`, `Missing or out-of-order migration` or
  `Ledger has unknown migrations`: stale, so reset it.
- Pending migrations only: `npx nx run database:dev-migrate` is enough, so
  don't reset.
- Nothing pending: it's current. Reset only if the user asked.
- Connection refused: Docker or the container isn't running. Run
  `npx nx run database:dev-up` (Docker Desktop must be running; ask the user to
  start it if it isn't).

## 2. Note what it holds

Before deleting anything, record what will be lost and restored:

```sh
docker compose -f database/dev/compose.yaml exec -T postgres psql -U sedaia -d sedaia -Atc "
SELECT 'users', count(*) FROM admin.users UNION ALL
SELECT 'passkeys', count(*) FROM admin.passkeys UNION ALL
SELECT 'renders', count(*) FROM creation_renders UNION ALL
SELECT 'releases', count(*) FROM releases UNION ALL
SELECT 'builds', count(*) FROM release_builds"
```

A table that doesn't exist yet means it's missing, not empty. Passkeys,
sessions, any account other than `sakurasedaia`, and anything made by hand in the
admin panel are **not** restored. If the counts show more than the seeds
create, or the user didn't ask for the reset, say what will go and ask before
step 3. The run-plan skill's final-step reset counts as asked.

## 3. Reset and reseed

Run in order, from the repository root, each to completion:

```sh
npx nx run database:dev-reset                                # down -v: deletes the data volume
npx nx run database:dev-seed --output-style=static           # up, every migration, sudoer sakurasedaia / password
npx nx run database:dev-seed-renders --output-style=static   # 58 renders from /v1 + four in fixed states (needs network)
npx nx run database:dev-seed-releases --output-style=static  # legacy SACR + Blender Development releases, then the check
```

`dev-seed-renders` reads the live `/v1` catalog and the CDN, and copies four
renders' files into `wrangler dev`'s local R2. If it fails for lack of network,
carry on and report it.

## 4. Verify

- `dev-seed-releases` prints the check queries. Every query must return
  `(0 rows)` except the last ("Latest per branch"), which lists one row per
  branch.
- Run `DATABASE_URL=… node database/migrate.mjs verify-catalog` with the same
  local URL. Every check must pass.
- Count again as in step 2: users 1 (`sakurasedaia`), passkeys 0, and renders,
  releases and builds back to their earlier numbers or more.
- When the trigger was a failing admin page, ask the user to reload it. Don't
  start `wrangler dev` or the admin app yourself, and never `pkill workerd`.

## 5. Report

Report what was stale (the file the runner named), the counts before and
after, the check results, and what the user has to redo: sign in as
`sakurasedaia` / `password` and enroll a passkey again, and recreate anything made by
hand. Don't commit anything: the reset changes no tracked files.
