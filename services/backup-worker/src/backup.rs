//! The Durable Object behind the cron: runs [`crate::run`] on its container and
//! the bucket.
//!
//! Log lines carry the object name, counts, times and the labels in
//! [`crate::failure`], never an error's text.

use std::cell::Cell;
use std::pin::pin;
use std::time::Duration;

use futures_util::future::{Either, select};
use serde_json::json;
use worker::{
    ByteStream, Container, ContainerStartupOptions, Date, Delay, DurableObject, Env, Request,
    Response, Result, State, console_error, console_log, console_warn, durable_object,
};

use crate::failure::Failure;
use crate::name::object_name;
use crate::r2::R2Upload;
use crate::run::{Dump, Host, RUN_TIMEOUT, run};

/// The port container/server.mjs listens on. Only the path of the URLs matters.
const PORT: u16 = 8080;
const HEALTH_URL: &str = "http://container/health";
const DUMP_URL: &str = "http://container/dump";

/// How long one health request may take.
const ATTEMPT_TIMEOUT: Duration = Duration::from_secs(2);

#[durable_object]
pub struct BackupContainer {
    state: State,
    env: Env,
    /// Set while a run is in progress.
    running: Cell<bool>,
}

impl DurableObject for BackupContainer {
    fn new(state: State, env: Env) -> Self {
        Self {
            state,
            env,
            running: Cell::new(false),
        }
    }

    /// Reachable only through the `BACKUP_CONTAINER` binding, from the cron.
    async fn fetch(&self, _req: Request) -> Result<Response> {
        let began = Date::now().as_millis();
        let key = object_name(began as i64);
        let result = match self.state.container() {
            Some(container) => {
                let host = Runtime {
                    container,
                    env: &self.env,
                };
                run(&self.running, &host, &key, Delay::from(RUN_TIMEOUT)).await
            }
            None => Some(Err(Failure::Container)),
        };
        match result {
            None => {
                console_warn!("Skipped a backup: the previous one is still going");
                Response::ok("skipped")
            }
            Some(Ok(summary)) => {
                console_log!(
                    "{}",
                    json!({
                        "event": "backup",
                        "key": key,
                        "size": summary.uploaded.size,
                        "parts": summary.uploaded.parts,
                        "startMs": summary.start_ms,
                        "totalMs": Date::now().as_millis() - began,
                    })
                );
                Response::ok("done")
            }
            Some(Err(failure)) => {
                console_error!(
                    "{}",
                    json!({ "event": "backup_failed", "key": key, "reason": failure.label() })
                );
                Response::error("Backup failed", 500)
            }
        }
    }
}

struct Runtime<'a> {
    container: Container,
    env: &'a Env,
}

impl Host for Runtime<'_> {
    type Upload = R2Upload;
    type StreamError = worker::Error;
    type Body = ByteStream;

    fn running(&self) -> bool {
        self.container.running()
    }

    async fn destroy(&self) -> std::result::Result<(), ()> {
        self.container.destroy(None).await.map_err(|_| {
            console_warn!("The container could not be destroyed");
        })
    }

    fn start(&self) -> std::result::Result<(), Failure> {
        let url = self
            .env
            .secret("BACKUP_DATABASE_URL")
            .map_err(|_| Failure::MissingSecret)?
            .to_string();
        let mut options = ContainerStartupOptions::new();
        // Neon is on the public internet.
        options.enable_internet(true);
        options.add_env("DATABASE_URL", &url);
        self.container
            .start(Some(options))
            .map_err(|_| Failure::Container)
    }

    async fn healthy(&self) -> bool {
        let Ok(port) = self.container.get_tcp_port(PORT) else {
            return false;
        };
        let attempt = pin!(port.fetch(HEALTH_URL, None));
        matches!(
            select(attempt, Delay::from(ATTEMPT_TIMEOUT)).await,
            Either::Left((Ok(response), _)) if response.status_code() == 200
        )
    }

    async fn dump(&self) -> std::result::Result<Dump<ByteStream>, ()> {
        let port = self.container.get_tcp_port(PORT).map_err(drop)?;
        let mut response = port.fetch(DUMP_URL, None).await.map_err(drop)?;
        if response.status_code() != 200 {
            return Ok(Dump::Refused(response.text().await.unwrap_or_default()));
        }
        response.stream().map(Dump::Stream).map_err(drop)
    }

    async fn create_upload(&self, key: &str) -> std::result::Result<R2Upload, ()> {
        let bucket = self.env.bucket("BACKUPS").map_err(drop)?;
        R2Upload::create(bucket, key).await.map_err(drop)
    }

    fn now_ms(&self) -> u64 {
        Date::now().as_millis()
    }

    async fn sleep(&self, duration: Duration) {
        Delay::from(duration).await;
    }
}
