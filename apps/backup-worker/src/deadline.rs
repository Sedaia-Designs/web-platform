//! A time limit for a future.

use std::future::Future;
use std::pin::pin;

use futures_util::future::{Either, select};

/// The output of `work`, or `None` if `limit` finished first. `work` is dropped
/// then, so whatever it left unfinished is the caller's to clean up.
pub async fn within<T>(
    limit: impl Future<Output = ()>,
    work: impl Future<Output = T>,
) -> Option<T> {
    match select(pin!(work), pin!(limit)).await {
        Either::Left((output, _)) => Some(output),
        Either::Right(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use std::future::{pending, ready};

    use futures_executor::block_on;

    use super::*;

    #[test]
    fn gives_up_on_work_that_never_ends() {
        assert_eq!(block_on(within(ready(()), pending::<u8>())), None);
    }

    #[test]
    fn work_that_has_finished_wins_over_the_limit() {
        assert_eq!(block_on(within(ready(()), ready(7))), Some(7));
        assert_eq!(block_on(within(pending(), ready(7))), Some(7));
    }
}
