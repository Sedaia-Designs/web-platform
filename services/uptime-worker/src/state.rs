//! The alert state machine, one [`CheckState`] per check.

use serde::{Deserialize, Serialize};

use crate::checks::CheckResult;

/// Failures in a row before the alert goes out.
pub const ALERT_AFTER_FAILURES: u32 = 3;

/// How long a check stays down after an alert or reminder before the next reminder.
pub const REMINDER_INTERVAL_MS: i64 = 6 * 60 * 60 * 1000;

/// What is remembered about one check between runs.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckState {
    /// Failures in a row.
    pub failures: u32,
    /// When the first failure of the current streak happened.
    pub failing_since: Option<i64>,
    /// When the alert for this streak went out.
    pub alerted_at: Option<i64>,
    /// When the last alert or reminder went out.
    pub last_notified_at: Option<i64>,
    /// Status or error text of the latest result.
    pub last_status: Option<String>,
}

/// Something worth an email. `status` is always the text of the latest failure.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Event {
    Alert {
        failing_since: i64,
        status: String,
    },
    Reminder {
        failing_since: i64,
        status: String,
    },
    Recovery {
        failing_since: i64,
        down_for_ms: i64,
        status: String,
    },
}

impl Event {
    /// A short word for log lines.
    pub fn kind(&self) -> &'static str {
        match self {
            Event::Alert { .. } => "alert",
            Event::Reminder { .. } => "reminder",
            Event::Recovery { .. } => "recovery",
        }
    }
}

/// Applies one check result to the state, returning the new state and any event.
pub fn next(state: CheckState, result: &CheckResult, now: i64) -> (CheckState, Option<Event>) {
    if result.up {
        let event = state.alerted_at.map(|alerted_at| {
            let failing_since = state.failing_since.unwrap_or(alerted_at);
            Event::Recovery {
                failing_since,
                down_for_ms: now - failing_since,
                status: state.last_status.unwrap_or_default(),
            }
        });
        let recovered = CheckState {
            last_status: Some(result.status.clone()),
            ..CheckState::default()
        };
        return (recovered, event);
    }

    let failing_since = state.failing_since.unwrap_or(now);
    let mut new_state = CheckState {
        failures: state.failures.saturating_add(1),
        failing_since: Some(failing_since),
        last_status: Some(result.status.clone()),
        ..state
    };
    let status = result.status.clone();

    let event = match new_state.last_notified_at {
        None if new_state.failures >= ALERT_AFTER_FAILURES => {
            new_state.alerted_at = Some(now);
            Some(Event::Alert {
                failing_since,
                status,
            })
        }
        Some(last) if now - last >= REMINDER_INTERVAL_MS => Some(Event::Reminder {
            failing_since,
            status,
        }),
        _ => None,
    };
    if event.is_some() {
        new_state.last_notified_at = Some(now);
    }

    (new_state, event)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MINUTE: i64 = 60_000;
    const SIX_HOURS: i64 = 21_600_000;
    const START: i64 = 1_000_000;

    fn down(status: &str) -> CheckResult {
        CheckResult {
            up: false,
            status: status.to_string(),
        }
    }

    fn up() -> CheckResult {
        CheckResult {
            up: true,
            status: "HTTP 200".to_string(),
        }
    }

    /// Three failures a minute apart, the alert going out at `START + 2 min`.
    fn alerted() -> CheckState {
        let mut state = CheckState::default();
        for minute in 0..3 {
            state = next(state, &down("HTTP 500"), START + minute * MINUTE).0;
        }
        state
    }

    #[test]
    fn one_or_two_failures_then_recovery_send_nothing() {
        for failures in 1..=2 {
            let mut state = CheckState::default();
            for minute in 0..failures {
                let (new_state, event) = next(state, &down("HTTP 500"), START + minute * MINUTE);
                assert_eq!(event, None);
                state = new_state;
            }
            let (state, event) = next(state, &up(), START + failures * MINUTE);
            assert_eq!(event, None);
            assert_eq!(state.failures, 0);
            assert_eq!(state.failing_since, None);
        }
    }

    #[test]
    fn alerts_on_the_third_failure_with_the_start_of_the_streak() {
        let (state, first) = next(CheckState::default(), &down("HTTP 500"), START);
        let (state, second) = next(state, &down("HTTP 502"), START + MINUTE);
        let (state, third) = next(state, &down("HTTP 503"), START + 2 * MINUTE);

        assert_eq!(first, None);
        assert_eq!(second, None);
        assert_eq!(
            third,
            Some(Event::Alert {
                failing_since: START,
                status: "HTTP 503".to_string(),
            })
        );
        assert_eq!(state.failures, 3);
        assert_eq!(state.alerted_at, Some(START + 2 * MINUTE));
        assert_eq!(state.last_notified_at, Some(START + 2 * MINUTE));
        assert_eq!(state.last_status.as_deref(), Some("HTTP 503"));
    }

    #[test]
    fn does_not_alert_again_on_the_fourth_failure() {
        let (state, event) = next(alerted(), &down("HTTP 500"), START + 3 * MINUTE);

        assert_eq!(event, None);
        assert_eq!(state.failures, 4);
        assert_eq!(state.last_notified_at, Some(START + 2 * MINUTE));
    }

    #[test]
    fn reminds_every_six_hours_from_the_last_email() {
        let alert_at = START + 2 * MINUTE;
        let reminder = Some(Event::Reminder {
            failing_since: START,
            status: "timed out".to_string(),
        });

        let (state, early) = next(alerted(), &down("timed out"), alert_at + SIX_HOURS - 1);
        assert_eq!(early, None);
        let (state, first) = next(state, &down("timed out"), alert_at + SIX_HOURS);
        assert_eq!(first, reminder);
        assert_eq!(state.alerted_at, Some(alert_at));

        let (state, early) = next(state, &down("timed out"), alert_at + 2 * SIX_HOURS - 1);
        assert_eq!(early, None);
        let (_, second) = next(state, &down("timed out"), alert_at + 2 * SIX_HOURS);
        assert_eq!(second, reminder);
    }

    #[test]
    fn recovery_reports_the_downtime_and_resets_the_state() {
        let (state, event) = next(alerted(), &up(), START + 10 * MINUTE);

        assert_eq!(
            event,
            Some(Event::Recovery {
                failing_since: START,
                down_for_ms: 600_000,
                status: "HTTP 500".to_string(),
            })
        );
        assert_eq!(
            state,
            CheckState {
                last_status: Some("HTTP 200".to_string()),
                ..CheckState::default()
            }
        );

        let (state, event) = next(state, &down("HTTP 500"), START + 11 * MINUTE);
        assert_eq!(event, None);
        assert_eq!(state.failures, 1);
        assert_eq!(state.failing_since, Some(START + 11 * MINUTE));
    }

    #[test]
    fn state_survives_a_json_round_trip() {
        let state = alerted();
        let json = serde_json::to_string(&state).unwrap();

        assert_eq!(serde_json::from_str::<CheckState>(&json).unwrap(), state);
    }
}
