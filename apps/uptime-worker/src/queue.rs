//! Notices waiting to be emailed.
//!
//! A notice stays queued until a send succeeds, so a failed send or a missing
//! recipient list only delays it.

use serde::{Deserialize, Serialize};

use crate::email::Notice;

/// How long a notice may wait before it is dropped.
pub const MAX_AGE_MS: i64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Queued {
    pub notice: Notice,
    pub queued_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Merged {
    /// What to email now, oldest first.
    pub queue: Vec<Queued>,
    /// What waited too long, for the caller to log.
    pub expired: Vec<Queued>,
}

/// Adds this run's notices behind the unsent ones and drops any older than
/// [`MAX_AGE_MS`].
pub fn merge(queue: Vec<Queued>, new: Vec<Notice>, now: i64) -> Merged {
    let (mut queue, expired): (Vec<_>, Vec<_>) = queue
        .into_iter()
        .partition(|queued| now - queued.queued_at <= MAX_AGE_MS);
    queue.extend(new.into_iter().map(|notice| Queued {
        notice,
        queued_at: now,
    }));
    Merged { queue, expired }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::Event;

    const DAY: i64 = 86_400_000;

    fn notice(check: &str) -> Notice {
        Notice {
            check: check.to_string(),
            event: Event::Alert {
                failing_since: 0,
                status: "HTTP 500".to_string(),
            },
        }
    }

    fn queued(check: &str, queued_at: i64) -> Queued {
        Queued {
            notice: notice(check),
            queued_at,
        }
    }

    #[test]
    fn new_notices_go_behind_the_unsent_ones() {
        let merged = merge(vec![queued("API", 1_000)], vec![notice("Panel")], 61_000);

        assert_eq!(
            merged.queue,
            vec![queued("API", 1_000), queued("Panel", 61_000)]
        );
        assert_eq!(merged.expired, vec![]);
    }

    #[test]
    fn unsent_notices_stay_on_a_run_with_nothing_new() {
        let merged = merge(vec![queued("API", 1_000)], vec![], 61_000);

        assert_eq!(merged.queue, vec![queued("API", 1_000)]);
    }

    #[test]
    fn drops_notices_older_than_a_day() {
        let queue = vec![queued("API", 999), queued("Panel", 1_000)];

        let merged = merge(queue, vec![], 1_000 + DAY);

        assert_eq!(merged.queue, vec![queued("Panel", 1_000)]);
        assert_eq!(merged.expired, vec![queued("API", 999)]);
    }
}
