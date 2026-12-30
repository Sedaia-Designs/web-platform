//! The `sedaia-uptime` Worker.
//!
//! The core (what to check, when to send email and what it says) uses no `worker`
//! types, so it runs natively under `cargo test`; its times are Unix milliseconds,
//! passed in by the caller. `monitor` and `worker_entry` are the glue around it.

pub mod checks;
pub mod email;
pub mod heartbeat;
mod monitor;
pub mod queue;
pub mod recipients;
pub mod state;
mod worker_entry;
