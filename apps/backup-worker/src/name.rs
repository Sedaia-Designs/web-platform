//! Object names.

use chrono::DateTime;

/// What every archive's name starts with.
pub const PREFIX: &str = "sedaia-content-db-main-";
const SUFFIX: &str = ".dump";

/// `sedaia-content-db-main-<YYYYMMDDTHHMMSSZ>.dump`, in UTC, for a time in Unix
/// milliseconds. The prune and restore tools match on this shape.
pub fn object_name(now_ms: i64) -> String {
    let time = DateTime::from_timestamp_millis(now_ms).unwrap_or_default();
    format!("{PREFIX}{}{SUFFIX}", time.format("%Y%m%dT%H%M%SZ"))
}

/// Whether `key` has the shape [`object_name`] writes.
pub fn is_archive_name(key: &str) -> bool {
    let Some(stamp) = key
        .strip_prefix(PREFIX)
        .and_then(|rest| rest.strip_suffix(SUFFIX))
    else {
        return false;
    };
    stamp.len() == 16
        && stamp.bytes().enumerate().all(|(at, byte)| match at {
            8 => byte == b'T',
            15 => byte == b'Z',
            _ => byte.is_ascii_digit(),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_archive_after_the_utc_second() {
        // 2026-03-04T05:06:07.890Z
        assert_eq!(
            object_name(1_772_600_767_890),
            "sedaia-content-db-main-20260304T050607Z.dump"
        );
    }

    #[test]
    fn knows_an_archive_by_its_name() {
        assert!(is_archive_name(
            "sedaia-content-db-main-20260304T050607Z.dump"
        ));
        for key in [
            "sedaia-content-db-main-20260304T050607.dump",
            "sedaia-content-db-main-20260304-050607Z.dump",
            "sedaia-content-db-main-2026030aT050607Z.dump",
            "sedaia-content-db-main-20260304T050607Z.dump.old",
            "old/sedaia-content-db-main-20260304T050607Z.dump",
            "sedaia-content-db-main-.dump",
        ] {
            assert!(!is_archive_name(key), "{key}");
        }
    }
}
