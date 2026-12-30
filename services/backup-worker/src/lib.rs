//! The `sedaia-backup` Worker: once a day it has a container run `pg_dump` and
//! streams the dump into R2.
//!
//! The core (a run's steps and time limit, the upload, the archive's name, what
//! may be logged and what `/latest` answers) uses no `worker` types, so it runs
//! natively under `cargo test`, with the container and bucket behind traits.
//! `backup`, `r2` and `worker_entry` are the glue around it.

mod backup;
pub mod deadline;
pub mod failure;
pub mod latest;
pub mod name;
mod r2;
pub mod run;
pub mod upload;
mod worker_entry;
