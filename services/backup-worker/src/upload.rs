//! Writes a stream of unknown length into a multipart upload. An object appears
//! only if the whole stream arrives: any error, or a stream with nothing in it,
//! aborts the upload.

use std::mem;
use std::pin::pin;

use futures_util::{Stream, StreamExt};

/// R2 needs every part but the last to be the same size, at least 5 MiB.
pub const PART_SIZE: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UploadError {
    Create,
    Stream,
    Empty,
    Part,
    Complete,
}

/// One multipart upload. Its errors carry nothing, as none of them may be logged.
#[allow(async_fn_in_trait)]
pub trait Multipart {
    type Part;

    /// `number` counts from 1.
    async fn upload_part(&self, number: u16, bytes: Vec<u8>) -> Result<Self::Part, ()>;
    async fn complete(&self, parts: Vec<Self::Part>) -> Result<(), ()>;
    async fn abort(&self) -> Result<(), ()>;
}

/// Regroups chunks of any size into [`PART_SIZE`] parts.
#[derive(Default)]
pub struct Parts {
    buffer: Vec<u8>,
}

impl Parts {
    /// Returns the parts that `chunk` fills.
    pub fn push(&mut self, mut chunk: &[u8]) -> Vec<Vec<u8>> {
        let mut full = Vec::new();
        while !chunk.is_empty() {
            let take = chunk.len().min(PART_SIZE - self.buffer.len());
            self.buffer.extend_from_slice(&chunk[..take]);
            chunk = &chunk[take..];
            if self.buffer.len() == PART_SIZE {
                full.push(mem::take(&mut self.buffer));
            }
        }
        full
    }

    /// The shorter last part, if anything is left over.
    pub fn finish(self) -> Option<Vec<u8>> {
        (!self.buffer.is_empty()).then_some(self.buffer)
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Uploaded {
    pub size: u64,
    pub parts: usize,
}

/// Uploads `body` and completes the upload, or aborts it.
pub async fn upload<M: Multipart, E>(
    target: &M,
    body: impl Stream<Item = Result<Vec<u8>, E>>,
) -> Result<Uploaded, UploadError> {
    let result = write(target, body).await;
    if result.is_err() {
        // If this fails too, the bucket discards the unfinished upload by itself.
        let _ = target.abort().await;
    }
    result
}

async fn write<M: Multipart, E>(
    target: &M,
    body: impl Stream<Item = Result<Vec<u8>, E>>,
) -> Result<Uploaded, UploadError> {
    let mut body = pin!(body);
    let mut buffer = Parts::default();
    let mut parts = Vec::new();
    let mut size = 0;
    while let Some(chunk) = body.next().await {
        let chunk = chunk.map_err(|_| UploadError::Stream)?;
        size += chunk.len() as u64;
        for part in buffer.push(&chunk) {
            parts.push(send(target, parts.len(), part).await?);
        }
    }
    if size == 0 {
        return Err(UploadError::Empty);
    }
    if let Some(part) = buffer.finish() {
        parts.push(send(target, parts.len(), part).await?);
    }
    let count = parts.len();
    target
        .complete(parts)
        .await
        .map_err(|()| UploadError::Complete)?;
    Ok(Uploaded { size, parts: count })
}

async fn send<M: Multipart>(
    target: &M,
    sent: usize,
    bytes: Vec<u8>,
) -> Result<M::Part, UploadError> {
    let number = u16::try_from(sent + 1).map_err(|_| UploadError::Part)?;
    target
        .upload_part(number, bytes)
        .await
        .map_err(|()| UploadError::Part)
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use futures_executor::block_on;
    use futures_util::stream;

    use super::*;

    const MIB: usize = 1024 * 1024;

    #[derive(Default)]
    struct Fake {
        parts: RefCell<Vec<(u16, Vec<u8>)>>,
        completed: RefCell<Option<Vec<u16>>>,
        aborted: Cell<bool>,
        fail_part: bool,
        fail_complete: bool,
    }

    impl Multipart for Fake {
        type Part = u16;

        async fn upload_part(&self, number: u16, bytes: Vec<u8>) -> Result<u16, ()> {
            if self.fail_part {
                return Err(());
            }
            self.parts.borrow_mut().push((number, bytes));
            Ok(number)
        }

        async fn complete(&self, parts: Vec<u16>) -> Result<(), ()> {
            if self.fail_complete {
                return Err(());
            }
            *self.completed.borrow_mut() = Some(parts);
            Ok(())
        }

        async fn abort(&self) -> Result<(), ()> {
            self.aborted.set(true);
            Ok(())
        }
    }

    fn run(target: &Fake, chunks: Vec<Result<Vec<u8>, ()>>) -> Result<Uploaded, UploadError> {
        block_on(upload(target, stream::iter(chunks)))
    }

    #[test]
    fn splits_into_equal_parts_with_the_last_one_shorter() {
        let data: Vec<u8> = (0..13 * MIB).map(|i| (i % 251) as u8).collect();
        let target = Fake::default();
        let chunks = data.chunks(3 * MIB + 7).map(|c| Ok(c.to_vec())).collect();

        let uploaded = run(&target, chunks).unwrap();

        assert_eq!(
            uploaded,
            Uploaded {
                size: 13_631_488,
                parts: 3
            }
        );
        let parts = target.parts.borrow();
        let shape: Vec<_> = parts.iter().map(|(n, p)| (*n, p.len())).collect();
        assert_eq!(shape, [(1, 5 * MIB), (2, 5 * MIB), (3, 3 * MIB)]);
        assert!(parts.iter().flat_map(|(_, p)| p).eq(data.iter()));
        assert_eq!(*target.completed.borrow(), Some(vec![1, 2, 3]));
        assert!(!target.aborted.get());
    }

    #[test]
    fn a_dump_of_exactly_one_part_has_no_empty_second_one() {
        let target = Fake::default();
        let uploaded = run(&target, vec![Ok(vec![7; 5 * MIB])]).unwrap();
        assert_eq!(uploaded.parts, 1);
    }

    fn assert_aborted(target: Fake, chunks: Vec<Result<Vec<u8>, ()>>, error: UploadError) {
        assert_eq!(run(&target, chunks), Err(error));
        assert!(target.aborted.get());
        assert_eq!(*target.completed.borrow(), None);
    }

    #[test]
    fn aborts_when_the_stream_breaks_even_after_a_full_part() {
        assert_aborted(
            Fake::default(),
            vec![Ok(vec![1; 6 * MIB]), Err(())],
            UploadError::Stream,
        );
    }

    #[test]
    fn aborts_an_empty_dump() {
        assert_aborted(Fake::default(), vec![], UploadError::Empty);
        assert_aborted(Fake::default(), vec![Ok(vec![])], UploadError::Empty);
    }

    #[test]
    fn aborts_when_a_part_or_the_completion_fails() {
        let part = Fake {
            fail_part: true,
            ..Fake::default()
        };
        assert_aborted(part, vec![Ok(vec![1])], UploadError::Part);
        let complete = Fake {
            fail_complete: true,
            ..Fake::default()
        };
        assert_aborted(complete, vec![Ok(vec![1])], UploadError::Complete);
    }
}
