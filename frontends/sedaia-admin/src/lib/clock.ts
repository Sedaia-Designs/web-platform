import { createSignal } from 'solid-js';
import { publishToday } from '~/lib/dates';

// One clock for time-based state, such as whether a deleted render can still be restored or a
// scheduled one is still pending. Reading it inside a computation subscribes to a tick each
// minute, and when the tab becomes visible again, since background tabs throttle timers. The
// values themselves are always read fresh, so a read outside a computation is exact.

const MINUTE = 60_000;

const [minute, setMinute] = createSignal(0);
let started = false;

function bump() {
    setMinute((count) => count + 1);
}

function start() {
    if (started || typeof window === 'undefined') return;
    started = true;
    // Line the ticks up with the minute, so a date change is seen within a second of midnight
    setTimeout(
        () => {
            bump();
            setInterval(bump, MINUTE);
        },
        MINUTE - (Date.now() % MINUTE),
    );
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') bump();
    });
}

/** The current time in epoch milliseconds, re-read each minute by the computations using it. */
export function now(): number {
    start();
    minute();
    return Date.now();
}

/** Today's publish date, as YYYY-MM-DD, re-read each minute like {@link now}. */
export function today(): string {
    start();
    minute();
    return publishToday();
}
