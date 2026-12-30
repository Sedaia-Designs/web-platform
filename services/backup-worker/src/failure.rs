//! Why a run failed. These labels are all that is logged: errors from the runtime
//! and from pg_dump can carry the connection string or the database's host.

use crate::upload::UploadError;

/// The labels container/server.mjs sends.
const DUMP_REASONS: [&str; 7] = [
    "authentication failed",
    "permission denied",
    "server version mismatch",
    "connection failed",
    "invalid connection string",
    "pg_dump did not start",
    "other error",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failure {
    MissingSecret,
    Container,
    NotReady,
    TimedOut,
    Request,
    /// pg_dump failed before its first byte.
    Dump(&'static str),
    Upload(UploadError),
}

impl Failure {
    /// Reads the container's error body, taking only a label on the known list.
    pub fn from_dump_body(body: &str) -> Self {
        let value: Option<serde_json::Value> = serde_json::from_str(body).ok();
        let reason = value.as_ref().and_then(|value| value["reason"].as_str());
        let known = DUMP_REASONS
            .into_iter()
            .find(|known| reason == Some(*known));
        Self::Dump(known.unwrap_or("other error"))
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::MissingSecret => "BACKUP_DATABASE_URL is not set",
            Self::Container => "container could not start",
            Self::NotReady => "container did not become ready",
            Self::TimedOut => "timed out",
            Self::Request => "dump request failed",
            Self::Dump(reason) => reason,
            Self::Upload(UploadError::Create) => "upload could not start",
            Self::Upload(UploadError::Stream) => "dump was cut off",
            Self::Upload(UploadError::Empty) => "empty dump",
            Self::Upload(UploadError::Part) => "part upload failed",
            Self::Upload(UploadError::Complete) => "upload could not complete",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_a_known_reason_from_the_container() {
        let body = r#"{"exit":1,"signal":null,"reason":"authentication failed"}"#;
        assert_eq!(
            Failure::from_dump_body(body).label(),
            "authentication failed"
        );
    }

    #[test]
    fn never_passes_other_text_through() {
        for body in [
            r#"{"reason":"could not reach db.example.test"}"#,
            "could not reach db.example.test",
            "",
        ] {
            assert_eq!(Failure::from_dump_body(body).label(), "other error");
        }
    }
}
