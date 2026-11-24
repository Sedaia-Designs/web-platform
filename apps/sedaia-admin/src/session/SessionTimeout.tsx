import { onSettled, useContext } from 'solid-js';
import { postKeepalive } from '~/api';
import { trackActivity } from './activity';
import { SessionContext } from './context';
import { keepaliveDue } from './timing';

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

    return null;
}
