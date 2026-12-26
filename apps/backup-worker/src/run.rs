//! One backup run: a fresh container, its dump into a multipart upload, and no
//! container left behind, all within a time limit.

use std::cell::{Cell, OnceCell};
use std::future::Future;
use std::time::Duration;

use futures_util::Stream;

use crate::deadline::within;
use crate::failure::Failure;
use crate::upload::{Multipart, UploadError, Uploaded, upload};

/// How long a whole run may take.
pub const RUN_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// How long the container has to start answering.
const READY_TIMEOUT_MS: u64 = 60_000;
const RETRY_DELAY: Duration = Duration::from_millis(100);

/// What the container answered to the request for a dump.
pub enum Dump<B> {
    Stream(B),
    /// The body of an error answer.
    Refused(String),
}

/// The container, the bucket and the clock a run works with.
#[allow(async_fn_in_trait)]
pub trait Host {
    type Upload: Multipart;
    type StreamError;
    type Body: Stream<Item = Result<Vec<u8>, Self::StreamError>>;

    fn running(&self) -> bool;
    async fn destroy(&self) -> Result<(), ()>;
    /// Starts the container with the connection string.
    fn start(&self) -> Result<(), Failure>;
    /// One health request, which gives up by itself.
    async fn healthy(&self) -> bool;
    async fn dump(&self) -> Result<Dump<Self::Body>, ()>;
    async fn create_upload(&self, key: &str) -> Result<Self::Upload, ()>;
    fn now_ms(&self) -> u64;
    async fn sleep(&self, duration: Duration);
}

#[derive(Debug, PartialEq, Eq)]
pub struct Summary {
    pub uploaded: Uploaded,
    /// How long the container took to be ready.
    pub start_ms: u64,
}

/// Marks a run as in progress until it is dropped.
struct Running<'a>(&'a Cell<bool>);

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.set(false);
    }
}

/// Backs up to `key`, unless a run is already going (`None`): a second one would
/// destroy its container. `limit` finishes when the run has had [`RUN_TIMEOUT`].
pub async fn run<H: Host>(
    running: &Cell<bool>,
    host: &H,
    key: &str,
    limit: impl Future<Output = ()>,
) -> Option<Result<Summary, Failure>> {
    if running.replace(true) {
        return None;
    }
    let _running = Running(running);

    // Outside the timed work, so that it can still be aborted when time is up.
    let target = OnceCell::new();
    let result = match within(limit, dump_to_upload(host, key, &target)).await {
        Some(result) => result,
        None => {
            if let Some(target) = target.get() {
                // As in `upload`, the bucket discards what can't be aborted.
                let _ = target.abort().await;
            }
            Err(Failure::TimedOut)
        }
    };
    // A failure here is the host's to report; it doesn't change the outcome.
    let _ = destroy(host).await;
    Some(result)
}

async fn destroy<H: Host>(host: &H) -> Result<(), Failure> {
    if host.running() {
        host.destroy().await.map_err(|()| Failure::Container)?;
    }
    Ok(())
}

async fn dump_to_upload<H: Host>(
    host: &H,
    key: &str,
    target: &OnceCell<H::Upload>,
) -> Result<Summary, Failure> {
    // A running container still has the environment it was started with.
    destroy(host).await?;

    let began = host.now_ms();
    host.start()?;
    wait_until_ready(host).await?;
    let start_ms = host.now_ms() - began;

    let body = match host.dump().await.map_err(|()| Failure::Request)? {
        Dump::Stream(body) => body,
        Dump::Refused(body) => return Err(Failure::from_dump_body(&body)),
    };
    let created = host
        .create_upload(key)
        .await
        .map_err(|()| Failure::Upload(UploadError::Create))?;
    let target = target.get_or_init(|| created);
    let uploaded = upload(target, body).await.map_err(Failure::Upload)?;
    Ok(Summary { uploaded, start_ms })
}

/// `start` returns before the server listens, so this asks until it answers.
async fn wait_until_ready<H: Host>(host: &H) -> Result<(), Failure> {
    let deadline = host.now_ms() + READY_TIMEOUT_MS;
    while host.now_ms() < deadline {
        if host.healthy().await {
            return Ok(());
        }
        host.sleep(RETRY_DELAY).await;
    }
    Err(Failure::NotReady)
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::future::{pending, ready};
    use std::pin::{Pin, pin};
    use std::rc::Rc;

    use futures_executor::block_on;
    use futures_util::{FutureExt, StreamExt, stream};

    use super::*;

    /// What the fakes were asked to do, in order.
    type Calls = Rc<RefCell<Vec<&'static str>>>;

    struct FakeUpload(Calls);

    impl Multipart for FakeUpload {
        type Part = ();

        async fn upload_part(&self, _number: u16, _bytes: Vec<u8>) -> Result<(), ()> {
            self.0.borrow_mut().push("part");
            Ok(())
        }

        async fn complete(&self, _parts: Vec<()>) -> Result<(), ()> {
            self.0.borrow_mut().push("complete");
            Ok(())
        }

        async fn abort(&self) -> Result<(), ()> {
            self.0.borrow_mut().push("abort");
            Ok(())
        }
    }

    #[derive(Clone, Copy)]
    enum Answer {
        Dump,
        /// Sends more than one part, then nothing more, for ever.
        Stalls,
        Breaks,
        Refuses(&'static str),
    }

    struct Fake {
        calls: Calls,
        running: Cell<bool>,
        now: Cell<u64>,
        healthy: bool,
        answer: Answer,
    }

    impl Fake {
        fn new(answer: Answer) -> Self {
            Self {
                calls: Calls::default(),
                running: Cell::new(false),
                now: Cell::new(1_000),
                healthy: true,
                answer,
            }
        }

        fn call(&self, name: &'static str) {
            self.calls.borrow_mut().push(name);
        }
    }

    impl Host for Fake {
        type Upload = FakeUpload;
        type StreamError = ();
        type Body = Pin<Box<dyn Stream<Item = Result<Vec<u8>, ()>>>>;

        fn running(&self) -> bool {
            self.running.get()
        }

        async fn destroy(&self) -> Result<(), ()> {
            self.call("destroy");
            self.running.set(false);
            Ok(())
        }

        fn start(&self) -> Result<(), Failure> {
            self.call("start");
            self.running.set(true);
            Ok(())
        }

        async fn healthy(&self) -> bool {
            self.healthy
        }

        async fn dump(&self) -> Result<Dump<Self::Body>, ()> {
            self.call("dump");
            let chunk = || Ok(vec![1; 6 * 1024 * 1024]);
            Ok(match self.answer {
                Answer::Dump => Dump::Stream(stream::iter([Ok(vec![1, 2, 3])]).boxed_local()),
                Answer::Stalls => Dump::Stream(
                    stream::iter([chunk()])
                        .chain(stream::pending())
                        .boxed_local(),
                ),
                Answer::Breaks => Dump::Stream(stream::iter([chunk(), Err(())]).boxed_local()),
                Answer::Refuses(body) => Dump::Refused(body.to_string()),
            })
        }

        async fn create_upload(&self, _key: &str) -> Result<FakeUpload, ()> {
            self.call("create");
            Ok(FakeUpload(self.calls.clone()))
        }

        fn now_ms(&self) -> u64 {
            self.now.get()
        }

        async fn sleep(&self, duration: Duration) {
            self.now.set(self.now.get() + duration.as_millis() as u64);
        }
    }

    fn backup(host: &Fake) -> Result<Summary, Failure> {
        block_on(run(&Cell::new(false), host, "key", pending())).unwrap()
    }

    #[test]
    fn starts_dumps_uploads_and_destroys() {
        let host = Fake::new(Answer::Dump);
        let summary = backup(&host).unwrap();
        assert_eq!(summary.uploaded, Uploaded { size: 3, parts: 1 });
        assert_eq!(
            *host.calls.borrow(),
            ["start", "dump", "create", "part", "complete", "destroy"]
        );
    }

    #[test]
    fn destroys_a_container_left_running_before_starting() {
        let host = Fake::new(Answer::Dump);
        host.running.set(true);
        backup(&host).unwrap();
        assert_eq!(host.calls.borrow()[..2], ["destroy", "start"]);
    }

    #[test]
    fn destroys_the_container_after_a_failure() {
        let host = Fake::new(Answer::Breaks);
        assert_eq!(backup(&host), Err(Failure::Upload(UploadError::Stream)));
        assert_eq!(
            *host.calls.borrow(),
            ["start", "dump", "create", "part", "abort", "destroy"]
        );
    }

    #[test]
    fn an_error_answer_becomes_its_label_and_uploads_nothing() {
        let host = Fake::new(Answer::Refuses(r#"{"reason":"permission denied"}"#));
        assert_eq!(backup(&host).unwrap_err().label(), "permission denied");
        assert_eq!(*host.calls.borrow(), ["start", "dump", "destroy"]);
    }

    #[test]
    fn a_stalled_dump_is_aborted_and_destroyed_when_time_is_up() {
        let host = Fake::new(Answer::Stalls);
        let result = block_on(run(&Cell::new(false), &host, "key", ready(()))).unwrap();
        assert_eq!(result.unwrap_err().label(), "timed out");
        assert_eq!(
            *host.calls.borrow(),
            ["start", "dump", "create", "part", "abort", "destroy"]
        );
    }

    #[test]
    fn gives_a_container_a_minute_to_answer() {
        let host = Fake {
            healthy: false,
            ..Fake::new(Answer::Dump)
        };
        assert_eq!(backup(&host), Err(Failure::NotReady));
        assert_eq!(host.now.get(), 1_000 + 60_000);
        assert_eq!(*host.calls.borrow(), ["start", "destroy"]);
    }

    #[test]
    fn skips_a_run_while_another_is_going() {
        let running = Cell::new(false);
        let first = Fake::new(Answer::Stalls);
        let second = Fake::new(Answer::Dump);
        {
            let mut going = pin!(run(&running, &first, "key", pending()));
            assert!(going.as_mut().now_or_never().is_none());

            assert_eq!(block_on(run(&running, &second, "key", pending())), None);
            assert!(second.calls.borrow().is_empty());
        }
        // The first one is gone, however it ended.
        assert!(block_on(run(&running, &second, "key", pending())).is_some());
    }
}
