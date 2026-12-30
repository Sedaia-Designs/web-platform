//! [`Multipart`] and [`Listing`] over the bucket binding.

use worker::{Bucket, MultipartUpload, UploadedPart};

use crate::latest::{Listing, ListingError, Object, Page};
use crate::name::PREFIX;
use crate::upload::Multipart;

pub struct R2Upload {
    bucket: Bucket,
    key: String,
    upload: MultipartUpload,
}

impl R2Upload {
    pub async fn create(bucket: Bucket, key: &str) -> worker::Result<Self> {
        let upload = bucket.create_multipart_upload(key).execute().await?;
        Ok(Self {
            bucket,
            key: key.to_string(),
            upload,
        })
    }
}

impl Multipart for R2Upload {
    type Part = UploadedPart;

    async fn upload_part(&self, number: u16, bytes: Vec<u8>) -> Result<UploadedPart, ()> {
        self.upload.upload_part(number, bytes).await.map_err(drop)
    }

    async fn complete(&self, parts: Vec<UploadedPart>) -> Result<(), ()> {
        // `complete` consumes its handle, and `self` must stay able to abort.
        let handle = self
            .bucket
            .resume_multipart_upload(&self.key, self.upload.upload_id().await)
            .map_err(drop)?;
        handle.complete(parts).await.map(drop).map_err(drop)
    }

    async fn abort(&self) -> Result<(), ()> {
        self.upload.abort().await.map_err(drop)
    }
}

/// The objects whose names start like an archive's.
pub struct Archives(pub Bucket);

impl Listing for Archives {
    async fn page(&self, cursor: Option<String>) -> Result<Page, ListingError> {
        let mut list = self.0.list().prefix(PREFIX);
        if let Some(cursor) = cursor {
            list = list.cursor(cursor);
        }
        let objects = list.execute().await.map_err(|_| ListingError)?;
        let next = if objects.truncated() {
            // Without a cursor the rest can't be read, and the newest may be in it.
            Some(objects.cursor().ok_or(ListingError)?)
        } else {
            None
        };
        Ok(Page {
            objects: objects
                .objects()
                .iter()
                .map(|object| Object {
                    key: object.key(),
                    uploaded_ms: object.uploaded().as_millis() as i64,
                })
                .collect(),
            next,
        })
    }
}
