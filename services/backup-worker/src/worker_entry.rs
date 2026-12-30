//! The Worker's handlers. The cron one wakes the Durable Object that does the
//! work. The fetch one answers `GET /latest` for the monitor's service binding,
//! its only caller as the Worker has no public URL, and 404 for everything else.

use worker::{
    Context, Env, Method, Request, Response, Result, ScheduleContext, ScheduledEvent,
    console_error, event,
};

use crate::latest::{ListingError, PATH, body, newest_upload};
use crate::r2::Archives;

/// The one object that drives the container.
const OBJECT_NAME: &str = "backup";

#[event(scheduled)]
async fn scheduled(_event: ScheduledEvent, env: Env, _ctx: ScheduleContext) {
    // A failed run is logged by the object; the next cron tries again.
    // Only a fixed label: the runtime's error text is never logged.
    if run(&env).await.is_err() {
        console_error!("The backup run could not be reached");
    }
}

async fn run(env: &Env) -> Result<()> {
    env.durable_object("BACKUP_CONTAINER")?
        .id_from_name(OBJECT_NAME)?
        .get_stub()?
        .fetch_with_str("https://backup/run")
        .await?;
    Ok(())
}

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    if req.method() != Method::Get || req.path() != PATH {
        return Response::error("Not found", 404);
    }
    let uploaded = match env.bucket("BACKUPS") {
        Ok(bucket) => newest_upload(&Archives(bucket)).await,
        Err(_) => Err(ListingError),
    };
    let Ok(uploaded) = uploaded else {
        console_error!("The bucket could not be listed");
        return Response::error("Internal error", 500);
    };
    let response = Response::ok(body(uploaded))?;
    response.headers().set("Content-Type", "application/json")?;
    response.headers().set("Cache-Control", "no-store")?;
    Ok(response)
}
