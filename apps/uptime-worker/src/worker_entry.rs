//! The Worker's handlers. The cron one wakes the Durable Object that does the work.

use worker::{Context, Env, Request, Response, Result, ScheduleContext, ScheduledEvent, event};

/// The one object holding the monitor's state.
const OBJECT_NAME: &str = "monitor";

#[event(scheduled)]
async fn scheduled(_event: ScheduledEvent, env: Env, _ctx: ScheduleContext) {
    if let Err(error) = run(&env).await {
        worker::console_error!("The monitor run failed: {error}");
    }
}

async fn run(env: &Env) -> Result<()> {
    let stub = env
        .durable_object("MONITOR")?
        .id_from_name(OBJECT_NAME)?
        .get_stub()?;
    let response = stub.fetch_with_str("https://monitor/run").await?;
    match response.status_code() {
        200 => Ok(()),
        status => Err(format!("the Durable Object answered {status}").into()),
    }
}

/// The custom domain has no routes yet.
#[event(fetch)]
async fn fetch(_req: Request, _env: Env, _ctx: Context) -> Result<Response> {
    Response::error("Not found", 404)
}
