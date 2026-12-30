# Database backup (`sedaia-backup`)

A Rust Cloudflare Worker ([workers-rs](https://github.com/cloudflare/workers-rs)) that dumps the content database into a private R2 bucket once a day. It is deployed on its own, so the uptime monitor never holds the database's credentials.

A cron trigger (03:17 UTC) calls one Durable Object (`backup`), which starts a [container](https://developers.cloudflare.com/containers/), streams `pg_dump --format=custom` out of it into an R2 multipart upload and destroys it. The Worker has no public URL.

## A run

- The object is `sedaia-content-db-main-<YYYYMMDDTHHMMSSZ>.dump`, in UTC, in the bucket `sedaia-db-backups`.
- The container has 60 seconds to start answering, and the whole run 10 minutes.
- An object appears only if the whole dump arrives. Any failure, an empty dump or the time limit aborts the upload.
- A run started while another is going is skipped. A failed run isn't retried until the next cron.
- One log line says what happened: `backup` with the name, size, part count and times, or `backup_failed` with the name and a fixed reason, such as `authentication failed`, `dump was cut off` or `timed out`. Neither the connection string nor an error's text is logged.

The container (`container/`) is `postgres:18-alpine` with a small Node server. `pg_dump`'s major version must match the database's. The server passes the connection string to `pg_dump` in `PG*` environment variables, never in its arguments, and refuses a URL with a query parameter it doesn't know.

## `GET /latest`

The monitor's service binding is the only caller. It answers 200 with the newest archive's upload time, or `null` when the bucket holds none, and nothing else about the bucket:

```json
{ "uploaded": "2026-12-26T03:17:05.000Z" }
```

Every other method or path answers 404. A listing that fails answers 500.

## Layout

| Path                  | What it holds                                        |
| --------------------- | ---------------------------------------------------- |
| `src/run.rs`          | A run's steps and time limit                         |
| `src/upload.rs`       | Part splitting and the multipart upload              |
| `src/latest.rs`       | The newest archive and the `/latest` answer          |
| `src/name.rs`         | Object names                                         |
| `src/failure.rs`      | The reasons that may be logged                       |
| `src/deadline.rs`     | A time limit for a future                            |
| `src/backup.rs`       | The Durable Object: the container, and the log lines |
| `src/r2.rs`           | The bucket binding                                   |
| `src/worker_entry.rs` | The cron and fetch handlers                          |
| `container/`          | The image, the dump server and the connection string |

Everything in `src/` but `backup.rs`, `r2.rs` and `worker_entry.rs` uses no `worker` types and is covered by `cargo test`. `container/` is covered by `node --test`; both run in `backup-worker:test`.

## The database role

The backup connects as `sedaia_backup`, which reads every table and writes none, never as the database's owner. Migration 016 grants it; see [database/README.md](../../database/README.md).

## Local development

Needs Docker running, and Rust with the `wasm32-unknown-unknown` target and `worker-build`:

```sh
rustup target add wasm32-unknown-unknown
cargo install worker-build --version '~0.10' --locked
```

Put the local database's URL in `services/backup-worker/.dev.vars` (ignored by Git). The host is `host.docker.internal`, because the container connects from inside Docker:

```sh
echo 'BACKUP_DATABASE_URL=postgresql://sedaia:sedaia_dev@host.docker.internal:5432/sedaia' > services/backup-worker/.dev.vars
```

With that database up, run the Worker, then fire the cron by hand and ask for the result:

```sh
npx nx run backup-worker:dev -- --test-scheduled
curl "http://localhost:8787/__scheduled?cron=17+3+*+*+*"
curl http://localhost:8787/latest
```

`/latest` answers on localhost only because `wrangler dev` serves the Worker there. The bucket is simulated under `.wrangler/`.

- Restart `wrangler dev` after editing `.dev.vars`; a running one keeps the old value.
- The first start builds the image, for `linux/amd64`, which takes longer on Apple silicon.
- Stopping `wrangler dev` can leave its `proxy-everything` sidecar containers running. List them, check they are this Worker's, and remove them:

    ```sh
    docker ps -a --filter name=sedaia-backup-BackupContainer
    docker rm -f <name>
    ```

## Checks and deploy

```sh
npx nx run-many -t test,lint,format-check,build,eslint:lint -p backup-worker
```

Before the first deploy, apply migration 016 to production. Then, from `services/backup-worker`:

1. Create the bucket, and the rule that deletes its objects 30 days after they are uploaded:

    ```sh
    npx wrangler r2 bucket create sedaia-db-backups
    npx wrangler r2 bucket lifecycle add sedaia-db-backups expire-after-30-days --expire-days 30
    npx wrangler r2 bucket lifecycle list sedaia-db-backups
    ```

2. Keep the bucket private: never enable its `r2.dev` URL or connect a custom domain. Both of these should show no public access:

    ```sh
    npx wrangler r2 bucket dev-url get sedaia-db-backups
    npx wrangler r2 bucket domain list sedaia-db-backups
    ```

3. Set the secret to `sedaia_backup`'s direct (unpooled) connection string on the production project, without printing it:

    ```sh
    neonctl connection-string main --project-id royal-thunder-75739462 --role-name sedaia_backup \
        | npx wrangler secret put BACKUP_DATABASE_URL
    ```

4. Deploy, which needs Docker to build the image:

    ```sh
    npx nx run backup-worker:deploy
    ```

Deploy `sedaia-backup` before `sedaia-uptime`, which binds it. After the first run, restore its archive into the local database to check it.
