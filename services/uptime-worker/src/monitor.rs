//! The Durable Object behind the cron: runs the checks, records heartbeats, keeps
//! the state and sends the email. The decisions are the core's; this only does
//! the I/O.
//!
//! Log lines carry check names and counts, never addresses or response bodies.

use std::cell::Cell;
use std::future::Future;
use std::pin::pin;
use std::time::Duration;

use futures_util::future::{Either, join, join_all, select};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use worker::email::SendEmailBuilder;
use worker::js_sys::{JsString, Reflect};
use worker::wasm_bindgen::JsValue;
use worker::{
    AbortController, CacheMode, Date, Delay, DurableObject, Env, Fetch, Request, RequestInit,
    Response, Result, State, console_error, console_log, console_warn, durable_object,
};

use crate::checks::{
    BACKUP_PATH, CHECK_TIMEOUT_MS, CHECKS, Check, CheckKind, CheckResult, DATABASE_PATH,
    FetchError, evaluate_backup, evaluate_database, evaluate_http,
};
use crate::email::{Email, Notice, compose};
use crate::heartbeat::{HEARTBEATS, Heartbeat, evaluate_heartbeat, find, heartbeat_name};
use crate::queue::{Queued, merge};
use crate::recipients::{Cached, RECIPIENTS_PATH, needs_refresh, parse_recipients};
use crate::state::{CheckState, next};

/// Only the path matters to a service binding.
const SERVICE_ORIGIN: &str = "https://service";

const RECIPIENTS_KEY: &str = "recipients";
const QUEUE_KEY: &str = "queue";

/// Left from when `backup` was a heartbeat.
const OLD_KEYS: [&str; 2] = ["heartbeat:backup", "heartbeat_first_seen:backup"];

#[derive(Deserialize)]
struct Row {
    value: String,
}

#[durable_object]
pub struct Monitor {
    state: State,
    env: Env,
    /// Set while a run is in progress, so a slow one is never doubled up.
    running: Cell<bool>,
}

/// Clears [`Monitor::running`] however the run ends.
struct Running<'a>(&'a Cell<bool>);

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.set(false);
    }
}

impl DurableObject for Monitor {
    fn new(state: State, env: Env) -> Self {
        Self {
            state,
            env,
            running: Cell::new(false),
        }
    }

    /// Reachable only through the `MONITOR` binding: `/run` from the cron, and
    /// `/heartbeat/{name}` from the fetch handler once it has checked the caller.
    async fn fetch(&self, req: Request) -> Result<Response> {
        let path = req.path();
        if path == "/run" {
            if self.running.replace(true) {
                console_warn!("Skipped a run: the previous one is still going");
            } else {
                let _running = Running(&self.running);
                self.run().await?;
            }
            return Response::ok("done");
        }
        // A run in progress doesn't block a beat.
        match heartbeat_name(&path).and_then(find) {
            Some(heartbeat) => {
                self.record(heartbeat)?;
                Ok(Response::empty()?.with_status(204))
            }
            None => Response::error("Not found", 404),
        }
    }
}

impl Monitor {
    fn create_table(&self) -> Result<()> {
        self.state.storage().sql().exec(
            "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
            None,
        )?;
        Ok(())
    }

    /// Stores the time of a beat, for the next run to judge.
    fn record(&self, heartbeat: &Heartbeat) -> Result<()> {
        self.create_table()?;
        let now = Date::now().as_millis() as i64;
        self.save(&beat_key(heartbeat), &now)?;
        console_log!("Heartbeat from {}", heartbeat.name);
        Ok(())
    }

    /// Judges a heartbeat from storage, noting when it was first looked for.
    fn check_heartbeat(&self, heartbeat: &Heartbeat, now: i64) -> Result<CheckResult> {
        let seen_key = format!("heartbeat_first_seen:{}", heartbeat.name);
        let first_seen = match self.load(&seen_key)? {
            Some(first_seen) => first_seen,
            None => {
                self.save(&seen_key, &now)?;
                now
            }
        };
        let last_beat = self.load(&beat_key(heartbeat))?;
        Ok(evaluate_heartbeat(heartbeat, last_beat, first_seen, now))
    }

    /// Deletes [`OLD_KEYS`], which writes nothing once they are gone. It can be
    /// removed after the deployed monitor has run once.
    fn delete_old_keys(&self) -> Result<()> {
        self.state.storage().sql().exec(
            "DELETE FROM kv WHERE key IN (?, ?)",
            OLD_KEYS.map(Into::into).to_vec(),
        )?;
        Ok(())
    }

    async fn run(&self) -> Result<()> {
        self.create_table()?;
        self.delete_old_keys()?;
        let now = Date::now().as_millis() as i64;
        let cached: Option<Cached> = self.load(RECIPIENTS_KEY)?;

        let (results, fetched) = join(
            join_all(CHECKS.iter().map(|check| self.check(check, now))),
            async {
                if needs_refresh(cached.as_ref().map(|c| c.fetched_at), now) {
                    self.fetch_recipients().await
                } else {
                    None
                }
            },
        )
        .await;

        // Nothing is awaited from here to the send, so this is stored as one write.
        let recipients = match fetched {
            Some(emails) => {
                let fresh = Cached {
                    emails,
                    fetched_at: now,
                };
                self.save(RECIPIENTS_KEY, &fresh)?;
                Some(fresh)
            }
            None => cached,
        };
        // A check without a verdict is left out, so its stored state stands.
        let mut named: Vec<(&str, CheckResult)> = CHECKS
            .iter()
            .zip(results)
            .filter_map(|(check, result)| Some((check.name, result?)))
            .collect();
        // Read after the awaits above, so a beat that arrived during them counts.
        for heartbeat in &HEARTBEATS {
            named.push((heartbeat.name, self.check_heartbeat(heartbeat, now)?));
        }
        let notices = self.apply(&named, now)?;
        let merged = merge(self.load(QUEUE_KEY)?.unwrap_or_default(), notices, now);
        for Queued { notice, .. } in &merged.expired {
            console_warn!(
                "Dropped an unsent {} for {} after 24 h",
                notice.event.kind(),
                notice.check
            );
        }
        self.save(QUEUE_KEY, &merged.queue)?;

        let down = named.iter().filter(|(_, result)| !result.up).count();
        console_log!("Ran {} checks, {down} down", named.len());

        let notices: Vec<Notice> = merged.queue.into_iter().map(|q| q.notice).collect();
        let Some(email) = compose(&notices) else {
            return Ok(());
        };
        let Some(recipients) = recipients else {
            console_warn!(
                "No cached recipients: {} notices stay queued",
                notices.len()
            );
            return Ok(());
        };
        match self.send(&email, &recipients.emails).await {
            Ok(()) => {
                self.save(QUEUE_KEY, &Vec::<Queued>::new())?;
                console_log!(
                    "Emailed {} notices to {} recipients",
                    notices.len(),
                    recipients.emails.len()
                );
            }
            Err(reason) => console_error!(
                "Sending failed ({reason}): {} notices stay queued",
                notices.len()
            ),
        }
        Ok(())
    }

    /// Moves each check's stored state on by its result and returns what to report.
    fn apply(&self, results: &[(&str, CheckResult)], now: i64) -> Result<Vec<Notice>> {
        let mut notices = Vec::new();
        for (name, result) in results {
            let key = format!("state:{name}");
            let state: CheckState = self.load(&key)?.unwrap_or_default();
            let (state, event) = next(state, result, now);
            self.save(&key, &state)?;
            if !result.up {
                console_log!("{name} is failing: {}", result.status);
            }
            notices.extend(event.map(|event| Notice {
                check: name.to_string(),
                event,
            }));
        }
        Ok(notices)
    }

    /// The verdict on one check, or `None` when this run can't tell.
    async fn check(&self, check: &Check, now: i64) -> Option<CheckResult> {
        match check.kind {
            CheckKind::Http { url } => Some(evaluate_http(get_status(url).await)),
            CheckKind::Database => Some(match self.ask("API", DATABASE_PATH).await {
                Ok((status, body)) => evaluate_database(Ok((status, &body))),
                Err(error) => evaluate_database(Err(error)),
            }),
            CheckKind::Backup => {
                let answer = self.ask("BACKUP", BACKUP_PATH).await;
                let outcome = match &answer {
                    Ok((status, body)) => Ok((*status, body.as_str())),
                    Err(error) => Err(*error),
                };
                evaluate_backup(outcome, now)
                    .inspect_err(|unknown| {
                        console_warn!("Kept the last verdict of {}: {unknown}", check.name)
                    })
                    .ok()
            }
        }
    }

    /// GETs a path over a service binding, returning status and body.
    async fn ask(
        &self,
        binding: &str,
        path: &str,
    ) -> std::result::Result<(u16, String), FetchError> {
        let request = async {
            let service = self.env.service(binding)?;
            let mut response = service
                .fetch(format!("{SERVICE_ORIGIN}{path}"), None)
                .await?;
            let body = response.text().await?;
            Ok::<_, worker::Error>((response.status_code(), body))
        };
        match timeout(request).await {
            Some(result) => result.map_err(|_| FetchError::Failed),
            None => Err(FetchError::Timeout),
        }
    }

    async fn fetch_recipients(&self) -> Option<Vec<String>> {
        let emails = match self.ask("API", RECIPIENTS_PATH).await {
            Ok((status, body)) => parse_recipients(status, &body),
            Err(_) => None,
        };
        if emails.is_none() {
            console_warn!("Could not refresh the recipients; keeping the cached list");
        }
        emails
    }

    /// Sends one message, addressed to the sender with everyone in Bcc so no
    /// recipient sees another's address. The error is a code safe to log.
    async fn send(&self, email: &Email, to: &[String]) -> std::result::Result<(), String> {
        let setup = |error: worker::Error| error.to_string();
        let from = self.env.var("EMAIL_FROM").map_err(setup)?.to_string();
        let sender = self.env.send_email("EMAIL").map_err(setup)?;
        let message = SendEmailBuilder::builder(&from, &from, &email.subject)
            .bcc_with_slice(to)
            .text(&email.body)
            .build();
        match timeout(sender.send_with_builder(&message)).await {
            Some(Ok(_)) => Ok(()),
            Some(Err(error)) => Err(error_code(error.as_ref())),
            None => Err("timed out".to_string()),
        }
    }

    fn load<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>> {
        let rows: Vec<Row> = self
            .state
            .storage()
            .sql()
            .exec("SELECT value FROM kv WHERE key = ?", vec![key.into()])?
            .to_array()?;
        // An unreadable value starts over rather than stopping every later run.
        Ok(rows.first().and_then(|row| {
            serde_json::from_str(&row.value)
                .inspect_err(|_| console_error!("Discarded an unreadable stored value: {key}"))
                .ok()
        }))
    }

    fn save<T: Serialize>(&self, key: &str, value: &T) -> Result<()> {
        let json = serde_json::to_string(value)?;
        self.state.storage().sql().exec(
            "INSERT INTO kv (key, value) VALUES (?, ?) \
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            vec![key.into(), json.into()],
        )?;
        Ok(())
    }
}

fn beat_key(heartbeat: &Heartbeat) -> String {
    format!("heartbeat:{}", heartbeat.name)
}

/// `work`'s output, or `None` once it has taken [`CHECK_TIMEOUT_MS`].
async fn timeout<F: Future>(work: F) -> Option<F::Output> {
    let delay = Delay::from(Duration::from_millis(CHECK_TIMEOUT_MS));
    match select(pin!(work), delay).await {
        Either::Left((output, _)) => Some(output),
        Either::Right(_) => None,
    }
}

/// The status of a GET after redirects, bypassing any cache so an edge copy can't
/// hide an origin outage. The request is aborted on timeout.
async fn get_status(url: &str) -> std::result::Result<u16, FetchError> {
    let mut init = RequestInit::new();
    init.with_cache(CacheMode::NoStore);
    let request = Request::new_with_init(url, &init).map_err(|_| FetchError::Failed)?;
    let controller = AbortController::default();
    let signal = controller.signal();
    let request = Fetch::Request(request);
    match timeout(request.send_with_signal(&signal)).await {
        Some(Ok(response)) => Ok(response.status_code()),
        Some(Err(_)) => Err(FetchError::Failed),
        None => {
            controller.abort();
            Err(FetchError::Timeout)
        }
    }
}

/// The `code` of a send error, such as `E_SENDER_NOT_VERIFIED`. The message is
/// left out because it may name an address.
fn error_code(error: &JsValue) -> String {
    Reflect::get(error, &JsString::from("code"))
        .ok()
        .and_then(|code| code.as_string())
        .unwrap_or_else(|| "no error code".to_string())
}
