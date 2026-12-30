# Uptime monitor (`sedaia-uptime`)

A Rust Cloudflare Worker ([workers-rs](https://github.com/cloudflare/workers-rs)) that checks the Sedaia sites every minute and emails the admin panel's sudoers, and root if it has an address, when something is down. It is deployed on its own, so a bad API deploy can't take the monitor down with it.

A cron trigger calls one Durable Object (`monitor`), which runs every check in parallel, stores the results in its SQLite storage and sends the email. The only public route on `monitor.sedaia-designs.org` is `POST /heartbeat/{name}`; everything else answers 404.

## Checks

Each check has 10 seconds. An HTTP check is up when the status is 2xx after redirects.

| Name                | Target                                                                |
| ------------------- | --------------------------------------------------------------------- |
| API                 | `https://api.sedaia-designs.org/v2/health`                            |
| Panel               | `https://admin.sedaia-designs.org/login`                              |
| Sedaia Designs site | `https://www.sedaia-designs.org`                                      |
| Sakura Sedaia site  | `https://www.sakura-sedaia.com`                                       |
| Docs site           | `https://docs.sedaia-designs.org`                                     |
| Asset CDN           | `https://assets.sedaia-designs.org/images/headers/about-preview.avif` |
| Database            | `GET /database` on the API's `MonitorEntrypoint` (200 `ok: true`)     |
| backup              | `GET /latest` on `sedaia-backup`: newest archive at most 36 hours old |

The list is in `src/checks.rs`. The stored state is keyed by name, so renaming a check starts it over.

The `backup` check asks the [backup Worker](../backup-worker/README.md) over a service binding when its newest archive was uploaded. It is down once that is over 36 hours ago, or at once when there is no archive yet. When the ask fails (a status other than 200, an unreadable answer, a timeout or an unreachable Worker), the run keeps the check's last verdict and logs a warning. A broken backup Worker therefore never alerts by itself, and a stale archive alerts only once `/latest` answers again.

## Heartbeats

One more check is down when a job stops reporting in. It shares the alerts below, and is listed in `src/heartbeat.rs`.

| Name       | Sent by                                  | Down when the last beat is over |
| ---------- | ---------------------------------------- | ------------------------------- |
| `api-cron` | The API's hourly cron, after its cleanup | 2 hours old                     |

One that has never arrived counts from the first run that looked for it, so a first deploy doesn't alert at once.

A beat is `POST /heartbeat/{name}` with `Authorization: Bearer <HEARTBEAT_SECRET>`. The body is never read.

| Answer | When                                                                           |
| ------ | ------------------------------------------------------------------------------ |
| 204    | The beat was recorded                                                          |
| 404    | Another path, or an unknown name                                               |
| 405    | A method other than `POST`, with `Allow: POST`                                 |
| 429    | More than 10 requests in 60 s from one IP, counted before the secret is read   |
| 401    | A missing or wrong secret, or no `HEARTBEAT_SECRET` set on the Worker (logged) |

The route's checks run in the order 404 (path), 405, 404 (name), 429, 401. Every response is `Cache-Control: no-store`. The IP is only the rate limit's key; the monitor doesn't store or log it. The secret is compared in constant time.

`HEARTBEAT_SECRET` is shared with `sedaia-api`. Generate one with `openssl rand -base64 32` and set it on both Workers with `npx wrangler secret put HEARTBEAT_SECRET`, run from each app's directory. A secret can't be added to a Worker that doesn't exist yet, so give this Worker's first deploy the secret in a dotenv file kept outside Git instead (below).

## Alerts

- An alert goes out on the 3rd failure in a row.
- While the check stays down, a reminder goes out every 6 hours.
- The first success after an alert sends a recovery email with how long it was down.
- One run sends at most one email, listing everything it has to report. It is addressed to the sender with every recipient in Bcc, so no one sees another's address. It is plain text and carries check names, times and a status such as `HTTP 500`, never a response body.

## Recipients

The addresses come from `GET /recipients` on the API's `MonitorEntrypoint` and are cached, because the API or database may be what is down. The list is fetched again once it is an hour old. A failed fetch or an empty list keeps the cached one.

## Unsent notices

A notice is stored before it is sent and stays queued if the send fails or no recipient list has been cached yet. It is retried every minute, together with anything new, and dropped with a log line after 24 hours.

## Layout

| Path                  | What it holds                                 |
| --------------------- | --------------------------------------------- |
| `src/state.rs`        | The alert state machine                       |
| `src/checks.rs`       | The check list and how outcomes are judged    |
| `src/heartbeat.rs`    | Heartbeat names, authorization and staleness  |
| `src/recipients.rs`   | The recipient cache policy                    |
| `src/queue.rs`        | The unsent queue                              |
| `src/email.rs`        | The email's subject and body                  |
| `src/monitor.rs`      | The Durable Object: fetches, storage, sending |
| `src/worker_entry.rs` | The cron and fetch handlers                   |

Everything but the last two uses no `worker` types and is covered by `cargo test`.

## Local development

Needs Rust with the `wasm32-unknown-unknown` target and `worker-build`:

```sh
rustup target add wasm32-unknown-unknown
cargo install worker-build --version '~0.10' --locked
```

The heartbeat route needs `HEARTBEAT_SECRET` in `services/uptime-worker/.dev.vars` (ignored by Git), matching the one in the API's `.env`:

```sh
echo 'HEARTBEAT_SECRET=local-dev-heartbeat-secret' > services/uptime-worker/.dev.vars
curl -i -X POST -H 'Authorization: Bearer local-dev-heartbeat-secret' http://localhost:8787/heartbeat/api-cron
```

`npx nx run uptime-worker:dev` runs `wrangler dev`. To reach the API over the service binding, run both Workers in one session, with the local database up and `apps/api-worker/.env` set up as that app's README describes. Run it from `services/uptime-worker`, where the build command has to start, and pass the API's `.env`, which Wrangler otherwise doesn't read for a second config:

```sh
cd services/uptime-worker
npx wrangler dev -c wrangler.jsonc -c ../../apps/api-worker/wrangler.jsonc --env-file ../../apps/api-worker/.env --test-scheduled
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
```

Without the API running, the database check fails and there are no recipients. The `backup` check reaches `sedaia-backup` when that Worker runs in a second terminal (`npx nx run backup-worker:dev -- --port 8788`, set up as [its README](../backup-worker/README.md#local-development) describes); without it, the check keeps its last verdict. Sends are only simulated: Wrangler logs each email and saves its text to a local file. The HTTP checks still reach the live sites.

## Checks and deploy

```sh
npx nx run-many -t test,lint,format-check,build -p uptime-worker
npx nx run uptime-worker:deploy
```

Set `HEARTBEAT_SECRET` on `sedaia-api` first. The first deploy of this Worker can't come before its secret, so pass it in a file, from the repository root (`.env/` is ignored by Git; wrangler reads the path from `services/uptime-worker`):

```sh
npx nx run uptime-worker:deploy --secrets-file=../../.env/uptime-worker.secrets.env
```

Deploy `sedaia-api` and `sedaia-backup` before it, because this Worker binds the API's entrypoint and the backup Worker. The first run caches the recipients. After deploying, make one check fail on purpose (for example, point a temporary check at a URL that answers 404) and confirm that the alert arrives after 3 minutes, the recovery email follows, and every sudoer with an email address got both.
