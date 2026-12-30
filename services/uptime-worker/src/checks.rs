//! The checks the monitor runs and how their outcomes are judged.
//!
//! Status texts are built here from the status code or the kind of error only, so
//! a response body or an error message can never reach an email.

use std::fmt;

use chrono::DateTime;
use serde::Deserialize;

/// How long any check may take.
pub const CHECK_TIMEOUT_MS: u64 = 10_000;

/// Path asked of the API's `MonitorEntrypoint` for the database check.
pub const DATABASE_PATH: &str = "/database";

/// Path asked of `sedaia-backup` for the backup check.
pub const BACKUP_PATH: &str = "/latest";

/// How old the newest archive may be before the backup check is down.
pub const BACKUP_MAX_AGE_MS: i64 = 36 * HOUR_MS;

const HOUR_MS: i64 = 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckKind {
    /// GET the URL, following redirects.
    Http { url: &'static str },
    /// GET [`DATABASE_PATH`] over the `API` service binding.
    Database,
    /// GET [`BACKUP_PATH`] over the `BACKUP` service binding.
    Backup,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Check {
    /// Shown in emails and used to key the stored state.
    pub name: &'static str,
    pub kind: CheckKind,
}

const fn http(name: &'static str, url: &'static str) -> Check {
    Check {
        name,
        kind: CheckKind::Http { url },
    }
}

pub const CHECKS: [Check; 8] = [
    http("API", "https://api.sedaia-designs.org/v2/health"),
    http("Panel", "https://admin.sedaia-designs.org/login"),
    http("Sedaia Designs site", "https://www.sedaia-designs.org"),
    http("Sakura Sedaia site", "https://www.sakura-sedaia.com"),
    http("Docs site", "https://docs.sedaia-designs.org"),
    http(
        "Asset CDN",
        "https://assets.sedaia-designs.org/images/headers/about-preview.avif",
    ),
    Check {
        name: "Database",
        kind: CheckKind::Database,
    },
    Check {
        name: "backup",
        kind: CheckKind::Backup,
    },
];

/// Why a request got no usable response.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FetchError {
    Timeout,
    Failed,
}

/// The verdict on one run of one check.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckResult {
    pub up: bool,
    pub status: String,
}

fn error_result(error: FetchError) -> CheckResult {
    let status = match error {
        FetchError::Timeout => format!("timed out after {} s", CHECK_TIMEOUT_MS / 1000),
        FetchError::Failed => "request failed".to_string(),
    };
    CheckResult { up: false, status }
}

/// Judges an HTTP check from the final status code, after redirects.
pub fn evaluate_http(outcome: Result<u16, FetchError>) -> CheckResult {
    match outcome {
        Ok(code) => CheckResult {
            up: (200..300).contains(&code),
            status: format!("HTTP {code}"),
        },
        Err(error) => error_result(error),
    }
}

#[derive(Deserialize)]
struct DatabaseBody {
    ok: bool,
}

/// Judges the database check from the status code and body text: only a 200
/// with `"ok": true` is up.
pub fn evaluate_database(outcome: Result<(u16, &str), FetchError>) -> CheckResult {
    match outcome {
        Ok((200, body)) => {
            let up = serde_json::from_str::<DatabaseBody>(body).is_ok_and(|body| body.ok);
            let status = if up {
                "HTTP 200".to_string()
            } else {
                "HTTP 200 without ok: true".to_string()
            };
            CheckResult { up, status }
        }
        Ok((code, _)) => CheckResult {
            up: false,
            status: format!("HTTP {code}"),
        },
        Err(error) => error_result(error),
    }
}

#[derive(Deserialize)]
struct LatestBody {
    /// Required, though it may be `null`: a body without it says nothing.
    #[serde(deserialize_with = "Option::deserialize")]
    uploaded: Option<String>,
}

/// Why the backup check could not be judged. It is safe to log.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackupUnknown {
    Status(u16),
    Body,
    Timestamp,
    Timeout,
    Failed,
}

impl fmt::Display for BackupUnknown {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Status(code) => write!(f, "HTTP {code}"),
            Self::Body => f.write_str("unreadable body"),
            Self::Timestamp => f.write_str("unreadable time"),
            Self::Timeout => f.write_str("timed out"),
            Self::Failed => f.write_str("request failed"),
        }
    }
}

/// Judges the backup check from the age of the newest archive: down once it is
/// over [`BACKUP_MAX_AGE_MS`], or when there is none. An ask that didn't say is
/// an error, not a verdict, so the last one stands.
pub fn evaluate_backup(
    outcome: Result<(u16, &str), FetchError>,
    now: i64,
) -> Result<CheckResult, BackupUnknown> {
    let body = match outcome {
        Ok((200, body)) => body,
        Ok((code, _)) => return Err(BackupUnknown::Status(code)),
        Err(FetchError::Timeout) => return Err(BackupUnknown::Timeout),
        Err(FetchError::Failed) => return Err(BackupUnknown::Failed),
    };
    let latest: LatestBody = serde_json::from_str(body).map_err(|_| BackupUnknown::Body)?;
    let Some(uploaded) = latest.uploaded else {
        return Ok(CheckResult {
            up: false,
            status: "no backup yet".to_string(),
        });
    };
    let uploaded = DateTime::parse_from_rfc3339(&uploaded)
        .map_err(|_| BackupUnknown::Timestamp)?
        .timestamp_millis();
    // A time ahead of this clock is skew, not an old archive.
    let age = (now - uploaded).max(0);
    let hours = age / HOUR_MS;
    let up = age <= BACKUP_MAX_AGE_MS;
    let status = if up {
        format!("last backup {hours} h ago")
    } else {
        format!("no backup for {hours} h")
    };
    Ok(CheckResult { up, status })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn result(up: bool, status: &str) -> CheckResult {
        CheckResult {
            up,
            status: status.to_string(),
        }
    }

    #[test]
    fn http_is_up_only_for_2xx() {
        assert_eq!(evaluate_http(Ok(200)), result(true, "HTTP 200"));
        assert_eq!(evaluate_http(Ok(299)), result(true, "HTTP 299"));
        assert_eq!(evaluate_http(Ok(199)), result(false, "HTTP 199"));
        assert_eq!(evaluate_http(Ok(301)), result(false, "HTTP 301"));
        assert_eq!(evaluate_http(Ok(404)), result(false, "HTTP 404"));
        assert_eq!(evaluate_http(Ok(503)), result(false, "HTTP 503"));
    }

    #[test]
    fn http_errors_are_down() {
        assert_eq!(
            evaluate_http(Err(FetchError::Timeout)),
            result(false, "timed out after 10 s")
        );
        assert_eq!(
            evaluate_http(Err(FetchError::Failed)),
            result(false, "request failed")
        );
    }

    #[test]
    fn database_is_up_for_200_with_ok_true() {
        assert_eq!(
            evaluate_database(Ok((200, r#"{"ok":true,"ms":12}"#))),
            result(true, "HTTP 200")
        );
    }

    #[test]
    fn database_is_down_for_any_other_200_body() {
        for body in [
            r#"{"ok":false,"ms":12}"#,
            r#"{"ok":"true"}"#,
            r#"{"ms":12}"#,
            "<html>secret</html>",
            "",
        ] {
            assert_eq!(
                evaluate_database(Ok((200, body))),
                result(false, "HTTP 200 without ok: true"),
                "body: {body}"
            );
        }
    }

    #[test]
    fn database_is_down_for_other_statuses_and_errors() {
        assert_eq!(
            evaluate_database(Ok((503, r#"{"ok":false,"ms":5000}"#))),
            result(false, "HTTP 503")
        );
        assert_eq!(
            evaluate_database(Ok((500, r#"{"ok":true}"#))),
            result(false, "HTTP 500")
        );
        assert_eq!(
            evaluate_database(Err(FetchError::Timeout)),
            result(false, "timed out after 10 s")
        );
        assert_eq!(
            evaluate_database(Err(FetchError::Failed)),
            result(false, "request failed")
        );
    }

    /// 2026-03-04T05:06:07.890Z
    const UPLOADED_MS: i64 = 1_772_600_767_890;
    const LATEST: &str = r#"{"uploaded":"2026-03-04T05:06:07.890Z"}"#;
    const THIRTY_SIX_HOURS: i64 = 129_600_000;

    fn backup_at(body: &str, now: i64) -> Result<CheckResult, BackupUnknown> {
        evaluate_backup(Ok((200, body)), now)
    }

    #[test]
    fn backup_is_a_check_of_that_name() {
        assert!(
            CHECKS
                .iter()
                .any(|check| check.name == "backup" && check.kind == CheckKind::Backup)
        );
    }

    #[test]
    fn backup_is_up_until_the_archive_is_over_36_hours_old() {
        assert_eq!(
            backup_at(LATEST, UPLOADED_MS),
            Ok(result(true, "last backup 0 h ago"))
        );
        // 3 h 59 min, reported in whole hours.
        assert_eq!(
            backup_at(LATEST, UPLOADED_MS + 14_340_000),
            Ok(result(true, "last backup 3 h ago"))
        );
        assert_eq!(
            backup_at(LATEST, UPLOADED_MS + THIRTY_SIX_HOURS),
            Ok(result(true, "last backup 36 h ago"))
        );
        assert_eq!(
            backup_at(LATEST, UPLOADED_MS + THIRTY_SIX_HOURS + 1),
            Ok(result(false, "no backup for 36 h"))
        );
    }

    #[test]
    fn backup_reads_a_time_without_milliseconds() {
        assert_eq!(
            backup_at(
                r#"{"uploaded":"2026-03-04T05:06:07Z"}"#,
                UPLOADED_MS + 7_200_000
            ),
            Ok(result(true, "last backup 2 h ago"))
        );
    }

    #[test]
    fn backup_is_down_when_there_is_no_archive() {
        assert_eq!(
            backup_at(r#"{"uploaded":null}"#, UPLOADED_MS),
            Ok(result(false, "no backup yet"))
        );
    }

    #[test]
    fn a_backup_from_the_future_is_new() {
        assert_eq!(
            backup_at(LATEST, UPLOADED_MS - 10 * THIRTY_SIX_HOURS),
            Ok(result(true, "last backup 0 h ago"))
        );
    }

    #[test]
    fn backup_has_no_verdict_when_the_ask_fails() {
        for code in [201, 404, 500] {
            assert_eq!(
                evaluate_backup(Ok((code, LATEST)), UPLOADED_MS),
                Err(BackupUnknown::Status(code))
            );
        }
        assert_eq!(
            evaluate_backup(Err(FetchError::Timeout), UPLOADED_MS),
            Err(BackupUnknown::Timeout)
        );
        assert_eq!(
            evaluate_backup(Err(FetchError::Failed), UPLOADED_MS),
            Err(BackupUnknown::Failed)
        );
    }

    #[test]
    fn backup_has_no_verdict_for_an_unreadable_answer() {
        for body in [
            "",
            "<html>secret</html>",
            "{}",
            r#"{"upload":null}"#,
            r#"{"uploaded":12}"#,
        ] {
            assert_eq!(
                backup_at(body, UPLOADED_MS),
                Err(BackupUnknown::Body),
                "body: {body}"
            );
        }
        for time in ["", "secret", "2026-03-04", "2026-13-04T05:06:07Z"] {
            let body = format!(r#"{{"uploaded":"{time}"}}"#);
            assert_eq!(
                backup_at(&body, UPLOADED_MS),
                Err(BackupUnknown::Timestamp),
                "time: {time}"
            );
        }
    }
}
