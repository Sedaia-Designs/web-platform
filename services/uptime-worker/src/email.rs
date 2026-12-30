//! The plain-text email for everything one cron run has to report.

use serde::{Deserialize, Serialize};

use crate::state::Event;

const SUBJECT_PREFIX: &str = "[Sedaia uptime]";

/// An event and the name of the check it happened to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Notice {
    pub check: String,
    pub event: Event,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Email {
    pub subject: String,
    pub body: String,
}

/// One email covering every notice, or `None` when there is nothing to report.
pub fn compose(notices: &[Notice]) -> Option<Email> {
    if notices.is_empty() {
        return None;
    }
    let body = notices.iter().map(section).collect::<Vec<_>>().join("\n");
    Some(Email {
        subject: subject(notices),
        body,
    })
}

fn subject(notices: &[Notice]) -> String {
    if let [notice] = notices {
        let what = match notice.event {
            Event::Alert { .. } => "is down",
            Event::Reminder { .. } => "is still down",
            Event::Recovery { .. } => "has recovered",
        };
        return format!("{SUBJECT_PREFIX} {} {what}", notice.check);
    }

    let count = |matches: fn(&Event) -> bool| notices.iter().filter(|n| matches(&n.event)).count();
    let counts = [
        (count(|e| matches!(e, Event::Alert { .. })), "down"),
        (count(|e| matches!(e, Event::Reminder { .. })), "still down"),
        (count(|e| matches!(e, Event::Recovery { .. })), "recovered"),
    ];
    let summary = counts
        .iter()
        .filter(|(count, _)| *count > 0)
        .map(|(count, label)| format!("{count} {label}"))
        .collect::<Vec<_>>()
        .join(", ");
    format!("{SUBJECT_PREFIX} {summary}")
}

fn section(notice: &Notice) -> String {
    let check = &notice.check;
    match &notice.event {
        Event::Alert {
            failing_since,
            status,
        } => format!(
            "{check} is down.\nFailing since: {}\nLast status: {status}\n",
            utc(*failing_since)
        ),
        Event::Reminder {
            failing_since,
            status,
        } => format!(
            "{check} is still down.\nFailing since: {}\nLast status: {status}\n",
            utc(*failing_since)
        ),
        Event::Recovery {
            failing_since,
            down_for_ms,
            status,
        } => format!(
            "{check} has recovered.\nFailing since: {}\nDown for: {}\nLast error: {status}\n",
            utc(*failing_since),
            duration(*down_for_ms)
        ),
    }
}

/// Unix milliseconds as `YYYY-MM-DDTHH:MM:SSZ`.
fn utc(ms: i64) -> String {
    let seconds = ms.div_euclid(1000);
    let time = seconds.rem_euclid(86_400);

    // Days to a calendar date, after Howard Hinnant's `civil_from_days`. It
    // counts from 1 March of year 0, so leap days fall at the end of a year.
    let days = seconds.div_euclid(86_400) + 719_468;
    let era = days.div_euclid(146_097);
    let day_of_era = days.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let month = if shifted_month < 10 {
        shifted_month + 3
    } else {
        shifted_month - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);

    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        time / 3600,
        time / 60 % 60,
        time % 60
    )
}

/// A duration in days, hours and minutes, rounded down.
fn duration(ms: i64) -> String {
    let minutes = ms / 60_000;
    if minutes < 1 {
        return "less than 1 min".to_string();
    }
    [
        (minutes / 1440, "d"),
        (minutes / 60 % 24, "h"),
        (minutes % 60, "min"),
    ]
    .iter()
    .filter(|(amount, _)| *amount > 0)
    .map(|(amount, unit)| format!("{amount} {unit}"))
    .collect::<Vec<_>>()
    .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::checks::{FetchError, evaluate_database};
    use crate::state::{CheckState, next};

    /// 2026-12-26T10:00:00Z.
    const TEN: i64 = 1_798_279_200_000;

    fn notice(check: &str, event: Event) -> Notice {
        Notice {
            check: check.to_string(),
            event,
        }
    }

    fn alert(check: &str) -> Notice {
        notice(
            check,
            Event::Alert {
                failing_since: TEN,
                status: "HTTP 500".to_string(),
            },
        )
    }

    #[test]
    fn no_events_make_no_email() {
        assert_eq!(compose(&[]), None);
    }

    #[test]
    fn a_single_alert_names_the_check() {
        assert_eq!(
            compose(&[alert("API")]),
            Some(Email {
                subject: "[Sedaia uptime] API is down".to_string(),
                body: "API is down.\nFailing since: 2026-12-26T10:00:00Z\nLast status: HTTP 500\n"
                    .to_string(),
            })
        );
    }

    #[test]
    fn batches_every_event_of_a_run_into_one_email() {
        let email = compose(&[
            alert("API"),
            alert("Panel"),
            notice(
                "Database",
                Event::Reminder {
                    failing_since: TEN,
                    status: "HTTP 503".to_string(),
                },
            ),
            notice(
                "Docs site",
                Event::Recovery {
                    failing_since: TEN,
                    down_for_ms: 3_900_000,
                    status: "request failed".to_string(),
                },
            ),
        ])
        .unwrap();

        assert_eq!(
            email.subject,
            "[Sedaia uptime] 2 down, 1 still down, 1 recovered"
        );
        assert_eq!(
            email.body,
            "API is down.\n\
             Failing since: 2026-12-26T10:00:00Z\n\
             Last status: HTTP 500\n\
             \n\
             Panel is down.\n\
             Failing since: 2026-12-26T10:00:00Z\n\
             Last status: HTTP 500\n\
             \n\
             Database is still down.\n\
             Failing since: 2026-12-26T10:00:00Z\n\
             Last status: HTTP 503\n\
             \n\
             Docs site has recovered.\n\
             Failing since: 2026-12-26T10:00:00Z\n\
             Down for: 1 h 5 min\n\
             Last error: request failed\n"
        );
    }

    #[test]
    fn response_bodies_never_reach_the_email() {
        let body = r#"{"ok":false,"error":"password=hunter2"}"#;
        let mut state = CheckState::default();
        let mut events = Vec::new();
        for outcome in [
            Ok((200, body)),
            Ok((500, body)),
            Ok((200, body)),
            Err(FetchError::Failed),
        ] {
            let (new_state, event) = next(state, &evaluate_database(outcome), TEN);
            state = new_state;
            events.extend(event.map(|event| notice("Database", event)));
        }

        let email = compose(&events).unwrap();

        assert!(email.body.contains("HTTP 200 without ok: true"));
        assert!(!email.body.contains("hunter2"));
        assert!(!email.subject.contains("hunter2"));
    }

    #[test]
    fn formats_times_as_utc() {
        assert_eq!(utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(utc(951_827_696_999), "2000-02-29T12:34:56Z");
        assert_eq!(utc(1_798_761_599_000), "2026-12-31T23:59:59Z");
        assert_eq!(utc(1_798_761_600_000), "2027-01-01T00:00:00Z");
        assert_eq!(utc(1_835_481_600_000), "2028-03-01T00:00:00Z");
    }

    #[test]
    fn formats_downtime() {
        assert_eq!(duration(59_999), "less than 1 min");
        assert_eq!(duration(120_000), "2 min");
        assert_eq!(duration(3_600_000), "1 h");
        assert_eq!(duration(93_780_000), "1 d 2 h 3 min");
    }
}
