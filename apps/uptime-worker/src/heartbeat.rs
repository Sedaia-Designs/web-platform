//! Heartbeats: jobs that report in with `POST /heartbeat/{name}`, and the
//! checks that go down when one stops.
//!
//! As in `checks`, status texts are built here from stored times only, so nothing
//! from a request can reach an email.

use subtle::ConstantTimeEq;

use crate::checks::CheckResult;

/// Path prefix of the heartbeat route, on the public domain and inside the Durable Object.
pub const HEARTBEAT_PREFIX: &str = "/heartbeat/";

const HOUR_MS: i64 = 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Heartbeat {
    /// The name in the route, shown in emails and used to key the stored times and state.
    pub name: &'static str,
    /// How old the last beat may be before the check is down.
    pub max_age_ms: i64,
}

pub const HEARTBEATS: [Heartbeat; 2] = [
    Heartbeat {
        name: "api-cron",
        max_age_ms: 2 * HOUR_MS,
    },
    Heartbeat {
        name: "backup",
        max_age_ms: 36 * HOUR_MS,
    },
];

/// The `{name}` of a `/heartbeat/{name}` path, known or not.
pub fn heartbeat_name(path: &str) -> Option<&str> {
    path.strip_prefix(HEARTBEAT_PREFIX)
        .filter(|name| !name.is_empty() && !name.contains('/'))
}

/// The heartbeat of that name, if there is one.
pub fn find(name: &str) -> Option<&'static Heartbeat> {
    HEARTBEATS.iter().find(|heartbeat| heartbeat.name == name)
}

/// Whether an `Authorization` header is `Bearer <secret>`. The token is compared
/// in constant time; only its length can be learnt from timing. An empty secret
/// matches nothing.
pub fn authorized(header: Option<&str>, secret: &str) -> bool {
    let Some(token) = header.and_then(|header| header.strip_prefix("Bearer ")) else {
        return false;
    };
    !secret.is_empty() && bool::from(token.as_bytes().ct_eq(secret.as_bytes()))
}

/// Judges a heartbeat from its stored times: up while the last beat is at most
/// `max_age_ms` old. One that has never beaten is aged from `first_seen`, when
/// the monitor first looked for it, so a fresh deploy doesn't alert at once.
pub fn evaluate_heartbeat(
    heartbeat: &Heartbeat,
    last_beat: Option<i64>,
    first_seen: i64,
    now: i64,
) -> CheckResult {
    let age = now - last_beat.unwrap_or(first_seen);
    let up = age <= heartbeat.max_age_ms;
    let status = match (up, last_beat) {
        (false, _) => format!("no heartbeat for {} h", age / HOUR_MS),
        (true, Some(_)) => "heartbeat received".to_string(),
        (true, None) => "waiting for the first heartbeat".to_string(),
    };
    CheckResult { up, status }
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: i64 = 1_000_000_000;
    const TWO_HOURS: i64 = 7_200_000;
    const THIRTY_SIX_HOURS: i64 = 129_600_000;

    fn result(up: bool, status: &str) -> CheckResult {
        CheckResult {
            up,
            status: status.to_string(),
        }
    }

    #[test]
    fn the_name_is_the_one_segment_after_the_prefix() {
        assert_eq!(heartbeat_name("/heartbeat/api-cron"), Some("api-cron"));
        assert_eq!(heartbeat_name("/heartbeat/unknown"), Some("unknown"));
        for path in [
            "/",
            "/heartbeat",
            "/heartbeat/",
            "/heartbeat/backup/",
            "/heartbeat/a/b",
            "/heartbeats/backup",
            "/run",
        ] {
            assert_eq!(heartbeat_name(path), None, "path: {path}");
        }
    }

    #[test]
    fn only_api_cron_and_backup_are_known() {
        assert_eq!(
            find("api-cron").map(|h| h.max_age_ms),
            Some(TWO_HOURS),
            "api-cron goes stale after 2 h"
        );
        assert_eq!(
            find("backup").map(|h| h.max_age_ms),
            Some(THIRTY_SIX_HOURS),
            "backup goes stale after 36 h"
        );
        for name in ["", "API-CRON", "database", "api-cron "] {
            assert_eq!(find(name), None, "name: {name}");
        }
    }

    #[test]
    fn accepts_only_the_exact_bearer_secret() {
        assert!(authorized(Some("Bearer s3cret"), "s3cret"));
        for header in [
            None,
            Some(""),
            Some("s3cret"),
            Some("Bearer"),
            Some("Bearer "),
            Some("Bearer s3cre"),
            Some("Bearer s3cret1"),
            Some("Bearer S3CRET"),
            Some("Bearer  s3cret"),
            Some("bearer s3cret"),
            Some("Basic s3cret"),
        ] {
            assert!(!authorized(header, "s3cret"), "header: {header:?}");
        }
    }

    #[test]
    fn an_empty_secret_matches_nothing() {
        assert!(!authorized(Some("Bearer "), ""));
    }

    #[test]
    fn is_up_until_the_last_beat_is_older_than_the_limit() {
        for (name, limit, stale) in [
            ("api-cron", TWO_HOURS, "no heartbeat for 2 h"),
            ("backup", THIRTY_SIX_HOURS, "no heartbeat for 36 h"),
        ] {
            let heartbeat = find(name).unwrap();
            // Seen long before the beat, which must be what counts.
            let seen = START - 10 * THIRTY_SIX_HOURS;
            assert_eq!(
                evaluate_heartbeat(heartbeat, Some(START), seen, START + limit),
                result(true, "heartbeat received")
            );
            assert_eq!(
                evaluate_heartbeat(heartbeat, Some(START), seen, START + limit + 1),
                result(false, stale)
            );
        }
    }

    #[test]
    fn one_that_never_beat_is_aged_from_when_it_was_first_seen() {
        let heartbeat = find("api-cron").unwrap();

        assert_eq!(
            evaluate_heartbeat(heartbeat, None, START, START),
            result(true, "waiting for the first heartbeat")
        );
        assert_eq!(
            evaluate_heartbeat(heartbeat, None, START, START + TWO_HOURS),
            result(true, "waiting for the first heartbeat")
        );
        // 3 h 59 min, reported in whole hours.
        assert_eq!(
            evaluate_heartbeat(heartbeat, None, START, START + 14_340_000),
            result(false, "no heartbeat for 3 h")
        );
    }

    #[test]
    fn a_stale_heartbeat_alerts_and_the_next_beat_recovers() {
        use crate::state::{CheckState, Event, next};

        let heartbeat = find("api-cron").unwrap();
        let stale_at = START + TWO_HOURS + 1;
        let mut state = CheckState::default();
        let mut events = Vec::new();
        for minute in 0..3 {
            let now = stale_at + minute * 60_000;
            let result = evaluate_heartbeat(heartbeat, Some(START), START, now);
            let (new_state, event) = next(state, &result, now);
            state = new_state;
            events.extend(event);
        }
        assert_eq!(
            events,
            [Event::Alert {
                failing_since: stale_at,
                status: "no heartbeat for 2 h".to_string(),
            }]
        );

        let now = stale_at + 180_000;
        let result = evaluate_heartbeat(heartbeat, Some(now), START, now);
        let (_, event) = next(state, &result, now);
        assert!(matches!(event, Some(Event::Recovery { .. })));
    }
}
