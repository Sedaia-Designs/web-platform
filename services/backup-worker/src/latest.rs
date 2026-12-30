//! `GET /latest`: when the newest archive was uploaded. The monitor's service
//! binding is its only caller, as the Worker has no public URL. The answer holds
//! that time and nothing else.

use chrono::{DateTime, SecondsFormat};
use serde_json::json;

use crate::name::is_archive_name;

pub const PATH: &str = "/latest";

/// One object in the bucket.
pub struct Object {
    pub key: String,
    pub uploaded_ms: i64,
}

/// One page of the bucket's listing.
pub struct Page {
    pub objects: Vec<Object>,
    /// Where the next page starts, if there is one.
    pub next: Option<String>,
}

/// The bucket couldn't be listed. It carries nothing, as nothing of it may be logged.
#[derive(Debug, PartialEq, Eq)]
pub struct ListingError;

#[allow(async_fn_in_trait)]
pub trait Listing {
    async fn page(&self, cursor: Option<String>) -> Result<Page, ListingError>;
}

/// The upload time of the newest archive, which is the one with the last name, as
/// the names sort by time. Other objects don't count.
pub async fn newest_upload(listing: &impl Listing) -> Result<Option<i64>, ListingError> {
    let mut newest: Option<Object> = None;
    let mut cursor = None;
    loop {
        let page = listing.page(cursor).await?;
        for object in page.objects {
            if is_archive_name(&object.key)
                && newest.as_ref().is_none_or(|newest| object.key > newest.key)
            {
                newest = Some(object);
            }
        }
        match page.next {
            Some(next) => cursor = Some(next),
            None => return Ok(newest.map(|newest| newest.uploaded_ms)),
        }
    }
}

/// `{"uploaded": "<ISO 8601, UTC>"}`, or `null` when there is no archive.
pub fn body(uploaded_ms: Option<i64>) -> String {
    let uploaded = uploaded_ms
        .and_then(DateTime::from_timestamp_millis)
        .map(|time| time.to_rfc3339_opts(SecondsFormat::Millis, true));
    json!({ "uploaded": uploaded }).to_string()
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use futures_executor::block_on;

    use super::*;

    /// Pages of `(key, upload time)`, asked for by the index the last one gave.
    struct Fake {
        pages: Vec<Vec<(&'static str, i64)>>,
        asked: RefCell<Vec<Option<String>>>,
    }

    impl Listing for Fake {
        async fn page(&self, cursor: Option<String>) -> Result<Page, ListingError> {
            self.asked.borrow_mut().push(cursor.clone());
            let index: usize = cursor.map_or(0, |cursor| cursor.parse().unwrap());
            Ok(Page {
                objects: self.pages[index]
                    .iter()
                    .map(|(key, uploaded_ms)| Object {
                        key: key.to_string(),
                        uploaded_ms: *uploaded_ms,
                    })
                    .collect(),
                next: (index + 1 < self.pages.len()).then(|| (index + 1).to_string()),
            })
        }
    }

    fn newest(pages: Vec<Vec<(&'static str, i64)>>) -> Option<i64> {
        let listing = Fake {
            pages,
            asked: RefCell::default(),
        };
        block_on(newest_upload(&listing)).unwrap()
    }

    #[test]
    fn takes_the_newest_name_across_pages() {
        let listing = Fake {
            pages: vec![
                vec![("sedaia-content-db-main-20260101T031700Z.dump", 10)],
                // An empty page can still have a next one.
                vec![],
                vec![
                    ("sedaia-content-db-main-20260301T031700Z.dump", 30),
                    ("sedaia-content-db-main-20260201T031700Z.dump", 99),
                ],
            ],
            asked: RefCell::default(),
        };
        assert_eq!(block_on(newest_upload(&listing)), Ok(Some(30)));
        assert_eq!(
            *listing.asked.borrow(),
            [None, Some("1".to_string()), Some("2".to_string())]
        );
    }

    #[test]
    fn ignores_keys_that_are_not_archives() {
        let pages = vec![vec![
            ("sedaia-content-db-main-20260101T031700Z.dump", 10),
            ("sedaia-content-db-main-99999999T999999Z.dump.partial", 20),
            ("sedaia-content-db-main-latest.dump", 30),
            ("zzz-20270101T031700Z.dump", 40),
        ]];
        assert_eq!(newest(pages), Some(10));
    }

    #[test]
    fn has_no_time_for_a_bucket_without_archives() {
        assert_eq!(newest(vec![vec![]]), None);
        assert_eq!(newest(vec![vec![("notes.txt", 5)]]), None);
        assert_eq!(body(None), r#"{"uploaded":null}"#);
    }

    #[test]
    fn answers_the_time_in_utc_and_nothing_else() {
        // 2026-03-04T05:06:07.890Z
        assert_eq!(
            body(Some(1_772_600_767_890)),
            r#"{"uploaded":"2026-03-04T05:06:07.890Z"}"#
        );
    }
}
