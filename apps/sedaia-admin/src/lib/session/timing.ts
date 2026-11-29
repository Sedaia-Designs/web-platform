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

/** How long before a deadline its warning shows. */
export const WARNING_LEAD_MS = 60_000;

/** How long to wait before asking the server again, after a check that didn't end the session. */
export const CHECK_RETRY_MS = 10_000;

/** The timer delay that fires at `deadline`, never negative. */
export function delayUntil(deadline: number, now: number): number {
    return Math.max(0, deadline - now);
}

/**
 * The warning to show: `'idle'` within a minute of the idle deadline, where staying signed in
 * is possible, and `'absolute'` within a minute of the absolute one, where it isn't. The
 * absolute notice wins when both apply.
 */
export type SessionNotice = 'none' | 'idle' | 'absolute';

/** What the client should do about the session's deadlines at a given time. */
export interface SessionStatus {
    notice: SessionNotice;
    /**
     * A deadline has passed, so ask the server (with `getSession()`) whether the session is
     * still live. Other POST requests can have moved the idle deadline without telling the
     * client, so a passed deadline alone doesn't end the session.
     */
    checkDue: boolean;
    /** When the status can next change; look again then. */
    nextChangeAt: number;
}

/**
 * Decides the session's status at `now`.
 *
 * @param deadlines The idle and absolute deadlines, as epoch milliseconds.
 * @param now The current time.
 * @param lastCheckedAt When the last server check started, if any. A check is due again
 *     {@link CHECK_RETRY_MS} after it, which covers a check that failed or a client clock
 *     running ahead of the server's.
 */
export function sessionStatus(
    deadlines: { idleExpiresAt: number; absoluteExpiresAt: number },
    now: number,
    lastCheckedAt?: number,
): SessionStatus {
    const { idleExpiresAt: idle, absoluteExpiresAt: absolute } = deadlines;

    let notice: SessionNotice = 'none';
    if (now >= absolute - WARNING_LEAD_MS) notice = 'absolute';
    else if (now >= idle - WARNING_LEAD_MS) notice = 'idle';

    if (now >= idle || now >= absolute) {
        const retryAt =
            lastCheckedAt === undefined ? now : lastCheckedAt + CHECK_RETRY_MS;
        const checkDue = now >= retryAt;
        return {
            notice,
            checkDue,
            nextChangeAt: checkDue ? now + CHECK_RETRY_MS : retryAt,
        };
    }

    const boundaries = [
        idle - WARNING_LEAD_MS,
        idle,
        absolute - WARNING_LEAD_MS,
        absolute,
    ].filter((at) => at > now);
    return { notice, checkDue: false, nextChangeAt: Math.min(...boundaries) };
}

/** The elevation's end while it lasts, or `null` once it has passed or when there is none. */
export function activeElevation(
    elevatedUntil: number | null,
    now: number,
): number | null {
    return elevatedUntil !== null && now < elevatedUntil ? elevatedUntil : null;
}

/**
 * When the session timer should next fire: at the status's next change, or at the end of a live
 * elevation when that comes first, so the navbar's indicator clears on time.
 */
export function nextWakeAt(
    statusChangeAt: number,
    elevatedUntil: number | null,
    now: number,
): number {
    const elevation = activeElevation(elevatedUntil, now);
    return elevation === null
        ? statusChangeAt
        : Math.min(statusChangeAt, elevation);
}

/** A time as the local 24-hour `hh:mm`. */
export function formatClock(time: number): string {
    const date = new Date(time);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
