//! The Worker's handlers. The cron one wakes the Durable Object that does the work,
//! and the fetch one takes heartbeats and hands them to it: only the object writes
//! state.

use worker::{
    Context, Env, Method, Request, Response, Result, ScheduleContext, ScheduledEvent, Stub,
    console_error, event,
};

use crate::heartbeat::{HEARTBEAT_PREFIX, authorized, find, heartbeat_name};

/// The one object holding the monitor's state.
const OBJECT_NAME: &str = "monitor";

#[event(scheduled)]
async fn scheduled(_event: ScheduledEvent, env: Env, _ctx: ScheduleContext) {
    if let Err(error) = run(&env).await {
        console_error!("The monitor run failed: {error}");
    }
}

fn monitor(env: &Env) -> Result<Stub> {
    env.durable_object("MONITOR")?
        .id_from_name(OBJECT_NAME)?
        .get_stub()
}

async fn run(env: &Env) -> Result<()> {
    let response = monitor(env)?.fetch_with_str("https://monitor/run").await?;
    match response.status_code() {
        200 => Ok(()),
        status => Err(format!("the Durable Object answered {status}").into()),
    }
}

/// The only route is `POST /heartbeat/{name}`. The request body is never read.
#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let response = heartbeat(&req, &env).await?;
    response.headers().set("Cache-Control", "no-store")?;
    Ok(response)
}

/// Checks the path, method, name, rate limit and secret, in that order, then has
/// the object record the beat. The limit comes before the secret, so guesses at
/// it are limited too.
async fn heartbeat(req: &Request, env: &Env) -> Result<Response> {
    let path = req.path();
    let Some(name) = heartbeat_name(&path) else {
        return Response::error("Not found", 404);
    };
    if req.method() != Method::Post {
        let response = Response::error("Method not allowed", 405)?;
        response.headers().set("Allow", "POST")?;
        return Ok(response);
    }
    let Some(heartbeat) = find(name) else {
        return Response::error("Not found", 404);
    };

    // Cloudflare always sets the header; without it, callers share one count.
    let ip = req.headers().get("CF-Connecting-IP")?.unwrap_or_default();
    if !env
        .rate_limiter("HEARTBEAT_RATE_LIMIT")?
        .limit(ip)
        .await?
        .success
    {
        return Response::error("Too many requests", 429);
    }

    let Ok(secret) = env.secret("HEARTBEAT_SECRET") else {
        console_error!("HEARTBEAT_SECRET is not set: every heartbeat is refused");
        return Response::error("Unauthorized", 401);
    };
    let header = req.headers().get("Authorization")?;
    if !authorized(header.as_deref(), &secret.to_string()) {
        return Response::error("Unauthorized", 401);
    }

    let url = format!("https://monitor{HEARTBEAT_PREFIX}{}", heartbeat.name);
    match monitor(env)?.fetch_with_str(&url).await?.status_code() {
        204 => Ok(Response::empty()?.with_status(204)),
        status => {
            console_error!(
                "Recording {} failed: the Durable Object answered {status}",
                heartbeat.name
            );
            Response::error("Internal error", 500)
        }
    }
}
