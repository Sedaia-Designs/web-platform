//! Cache policy for the alert recipients fetched from the API.
//!
//! The monitor keeps the last good list, because the API or database may be the
//! thing that is down when an alert is due.

use serde::{Deserialize, Serialize};

/// Path asked of the API's `MonitorEntrypoint` for the recipients.
pub const RECIPIENTS_PATH: &str = "/recipients";

/// Age at which the cached list is fetched again.
pub const REFRESH_AFTER_MS: i64 = 60 * 60 * 1000;

/// The last list a fetch gave, as stored between runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cached {
    pub emails: Vec<String>,
    pub fetched_at: i64,
}

/// Whether to fetch the list, given when a fetch last succeeded.
pub fn needs_refresh(last_success_at: Option<i64>, now: i64) -> bool {
    last_success_at.is_none_or(|at| now - at >= REFRESH_AFTER_MS)
}

#[derive(Deserialize)]
struct RecipientsBody {
    emails: Vec<String>,
}

/// The new list from a `/recipients` response, or `None` to keep the cached one.
///
/// An empty list also keeps the cache, so a bad query or a role change can't
/// silence alerts.
pub fn parse_recipients(status: u16, body: &str) -> Option<Vec<String>> {
    if status != 200 {
        return None;
    }
    serde_json::from_str::<RecipientsBody>(body)
        .ok()
        .map(|body| body.emails)
        .filter(|emails| !emails.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refreshes_when_never_fetched_or_an_hour_old() {
        let fetched = 5_000_000;

        assert!(needs_refresh(None, fetched));
        assert!(!needs_refresh(Some(fetched), fetched));
        assert!(!needs_refresh(Some(fetched), fetched + 3_599_999));
        assert!(needs_refresh(Some(fetched), fetched + 3_600_000));
        assert!(needs_refresh(Some(fetched), fetched + 7_200_000));
    }

    #[test]
    fn reads_the_emails_of_a_200() {
        assert_eq!(
            parse_recipients(200, r#"{"emails":["a@example.com","b@example.com"]}"#),
            Some(vec![
                "a@example.com".to_string(),
                "b@example.com".to_string()
            ])
        );
    }

    #[test]
    fn keeps_the_cache_for_an_empty_list() {
        assert_eq!(parse_recipients(200, r#"{"emails":[]}"#), None);
    }

    #[test]
    fn keeps_the_cache_for_a_non_200_or_a_bad_body() {
        assert_eq!(parse_recipients(503, r#"{"error":"unavailable"}"#), None);
        assert_eq!(
            parse_recipients(500, r#"{"emails":["a@example.com"]}"#),
            None
        );
        for body in [
            "",
            "not json",
            "{}",
            r#"{"emails":"a@example.com"}"#,
            r#"{"emails":[1]}"#,
        ] {
            assert_eq!(parse_recipients(200, body), None, "body: {body}");
        }
    }
}
