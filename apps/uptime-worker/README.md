# Uptime monitor (`sedaia-uptime`)

A Rust Cloudflare Worker ([workers-rs](https://github.com/cloudflare/workers-rs)) that checks the Sedaia sites every minute and emails the admin panel's sudoers, and root if it has an address, when something is down. It is deployed on its own, so a bad API deploy can't take the monitor down with it.

A cron trigger calls one Durable Object (`monitor`), which runs every check in parallel, stores the results in its SQLite storage and sends the email. The public domain, `monitor.sedaia-designs.org`, answers 404 to everything.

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

The list is in `src/checks.rs`. The stored state is keyed by name, so renaming a check starts it over.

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

`npx nx run uptime-worker:dev` runs `wrangler dev`. To reach the API over the service binding, run both Workers in one session, with the local database up and `apps/api-worker/.env` set up as that app's README describes. Run it from `apps/uptime-worker`, where the build command has to start, and pass the API's `.env`, which Wrangler otherwise doesn't read for a second config:

```sh
cd apps/uptime-worker
npx wrangler dev -c wrangler.jsonc -c ../api-worker/wrangler.jsonc --env-file ../api-worker/.env --test-scheduled
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
```

Without the API running, the database check fails and there are no recipients. Sends are only simulated: Wrangler logs each email and saves its text to a local file. The HTTP checks still reach the live sites.

## Checks and deploy

```sh
npx nx run-many -t test,lint,format-check,build -p uptime-worker
npx nx run uptime-worker:deploy
```

Deploy `sedaia-api` first, because it exports the entrypoint this Worker binds. The first run caches the recipients. After deploying, make one check fail on purpose (for example, point a temporary check at a URL that answers 404) and confirm that the alert arrives after 3 minutes, the recovery email follows, and every sudoer with an email address got both.
