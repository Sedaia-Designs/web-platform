import {
    createEffect,
    createMemo,
    createSignal,
    onSettled,
    useContext,
} from 'solid-js';
import { postKeepalive } from '~/api';
import { trackActivity } from './activity';
import { SessionContext } from './context';
import { delayUntil, keepaliveDue, sessionStatus } from './timing';

/**
 * Keeps an active session alive and shows the client side of the idle timeout. Render it once,
 * inside the protected layout's `SessionContext`. The server enforces every deadline; this only
 * follows them.
 */
export default function SessionTimeout() {
    const state = useContext(SessionContext);

    let lastKeepaliveAt: number | undefined;
    let keepaliveInFlight = false;

    /** Resets the server's idle timer, at most once a minute unless `force` is set. */
    function sendKeepalive(force = false): void {
        const now = Date.now();
        if (keepaliveInFlight) return;
        if (!force && !keepaliveDue(lastKeepaliveAt, now)) return;

        lastKeepaliveAt = now;
        keepaliveInFlight = true;
        postKeepalive()
            .then(
                (res) => state.extendIdle(res.idleExpiresAt),
                // Keep the last deadlines; the deadline check confirms with the server
                () => undefined,
            )
            .finally(() => {
                keepaliveInFlight = false;
            });
    }

    onSettled(() => trackActivity(document, () => sendKeepalive()));

    // The deadlines are timestamps, and `now` is the only thing that ticks: one timer moves it
    // to the next moment the status can change. Browsers throttle timers in background tabs,
    // so it also moves whenever the tab becomes visible again.
    const [now, setNow] = createSignal(Date.now());
    const status = createMemo(() => sessionStatus(state.deadlines(), now()));

    createEffect(
        () => status().nextChangeAt,
        (at) => {
            const timer = setTimeout(
                () => setNow(Date.now()),
                delayUntil(at, Date.now()),
            );
            return () => clearTimeout(timer);
        },
    );

    onSettled(() => {
        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') setNow(Date.now());
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () =>
            document.removeEventListener(
                'visibilitychange',
                onVisibilityChange,
            );
    });

    return null;
}
