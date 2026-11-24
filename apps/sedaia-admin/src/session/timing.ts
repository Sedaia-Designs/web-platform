// Timer decisions for the session timeout, as plain functions of the current time, so they can be
// tested without timers or DOM events. The server enforces every deadline; these only decide what
// the client shows and when it asks.

/** The shortest gap between two keepalives sent for user activity. */
export const KEEPALIVE_INTERVAL_MS = 60_000;

/**
 * Whether user activity at `now` should send a keepalive: none has been sent yet, or the last
 * one was sent at least {@link KEEPALIVE_INTERVAL_MS} ago.
 */
export function keepaliveDue(
    lastSentAt: number | undefined,
    now: number,
): boolean {
    return (
        lastSentAt === undefined || now - lastSentAt >= KEEPALIVE_INTERVAL_MS
    );
}
