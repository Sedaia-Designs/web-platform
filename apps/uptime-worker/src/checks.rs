//! The checks the monitor runs and how their outcomes are judged.
//!
//! Status texts are built here from the status code or the kind of error only, so
//! a response body or an error message can never reach an email.

use serde::Deserialize;

/// How long any check may take.
pub const CHECK_TIMEOUT_MS: u64 = 10_000;

/// Path asked of the API's `MonitorEntrypoint` for the database check.
pub const DATABASE_PATH: &str = "/database";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckKind {
    /// GET the URL, following redirects.
    Http { url: &'static str },
    /// GET [`DATABASE_PATH`] over the `API` service binding.
    Database,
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

pub const CHECKS: [Check; 7] = [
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
}
