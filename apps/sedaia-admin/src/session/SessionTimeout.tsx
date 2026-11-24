import {
    createEffect,
    createMemo,
    createSignal,
    onSettled,
    useContext,
} from 'solid-js';
import { useLocation, useNavigate } from '@solidjs/router';
import { getSession, guardSession, isUnauthorized, postKeepalive } from '~/api';
import { paths } from '~/router';
import { trackActivity } from './activity';
import { openSessionChannel, type SessionChannel } from './channel';
import { SessionContext } from './context';
import { returnPath } from './redirect';
import { delayUntil, keepaliveDue, sessionStatus } from './timing';

/**
 * Keeps an active session alive and shows the client side of the idle timeout. Render it once,
 * inside the protected layout's `SessionContext`. The server enforces every deadline; this only
 * follows them.
 */
export default function SessionTimeout() {
    const state = useContext(SessionContext);
    const navigate = useNavigate();
    const location = useLocation();

    // The other admin tabs: they take this tab's new deadlines, and follow a sign-out
    let channel: SessionChannel | undefined;
    onSettled(() => {
        channel = openSessionChannel((message) => {
            if (message.type === 'extended') {
                state.extendIdle(message.idleExpiresAt);
            } else {
                expire();
            }
        });
        return () => channel?.close();
    });

    /** Takes a new idle deadline from the server and shares it with the other tabs. */
    function takeIdleExpiry(idleExpiresAt: string): void {
        state.extendIdle(idleExpiresAt);
        channel?.post({ type: 'extended', idleExpiresAt });
    }

    let lastKeepaliveAt: number | undefined;
    let keepaliveInFlight = false;

    /** Resets the server's idle timer, at most once a minute unless `force` is set. */
    function sendKeepalive(force = false): void {
        const now = Date.now();
        if (keepaliveInFlight) return;
        if (!force && !keepaliveDue(lastKeepaliveAt, now)) return;

        lastKeepaliveAt = now;
        keepaliveInFlight = true;
        guardSession(postKeepalive())
            .then(
                (res) => takeIdleExpiry(res.idleExpiresAt),
                // A 401 already sent the user to sign in again; for anything else, keep the
                // last deadlines and let the deadline check confirm with the server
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
    const [lastCheckedAt, setLastCheckedAt] = createSignal<number>();
    const status = createMemo(() =>
        sessionStatus(state.deadlines(), now(), lastCheckedAt()),
    );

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

    // A passed deadline is only the client's view: another POST may have moved the idle deadline
    // on the server. This is the one place that asks before ending the session.
    const checkDue = createMemo(() => status().checkDue);
    createEffect(
        () => checkDue(),
        (due) => {
            if (due) checkSession();
        },
    );

    /**
     * Asks the server whether the session is still live, without extending it (a GET). A live
     * session brings its new deadlines; a 401 ends it here. Any other failure leaves the status
     * to ask again shortly.
     */
    function checkSession(): void {
        setLastCheckedAt(Date.now());
        getSession().then(
            (session) => {
                state.applySession(session);
                channel?.post({
                    type: 'extended',
                    idleExpiresAt: session.idleExpiresAt,
                });
                setNow(Date.now());
            },
            (error) => {
                if (isUnauthorized(error)) expire();
            },
        );
    }

    /**
     * Leaves for the login page, which comes back here after signing in again. No logout call:
     * the server has already ended the session.
     */
    function expire(): void {
        navigate(String(paths.login({ redirect: returnPath(location) })), {
            replace: true,
        });
    }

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

    // The warning dialogs follow the notice; a modal <dialog> keeps focus inside it
    let idleDialog!: HTMLDialogElement;
    let absoluteDialog!: HTMLDialogElement;
    const notice = createMemo(() => status().notice);

    createEffect(
        () => notice(),
        (current) => {
            toggleDialog(idleDialog, current === 'idle');
            toggleDialog(absoluteDialog, current === 'absolute');
        },
    );

    /** Escape on the idle warning counts as staying, since the key press is activity anyway. */
    function onIdleCancel(event: Event): void {
        event.preventDefault();
        sendKeepalive(true);
    }

    return (
        <>
            <dialog
                ref={(el) => (idleDialog = el)}
                class={'session-dialog'}
                aria-labelledby={'session-idle-title'}
                onCancel={onIdleCancel}
            >
                <h2 id={'session-idle-title'}>Are you still there?</h2>
                <p>
                    You'll be signed out in about a minute because you haven't
                    been active.
                </p>
                <button type={'button'} onClick={() => sendKeepalive(true)}>
                    Stay signed in
                </button>
            </dialog>
            <dialog
                ref={(el) => (absoluteDialog = el)}
                class={'session-dialog'}
                aria-labelledby={'session-absolute-title'}
            >
                <h2 id={'session-absolute-title'}>Your session is ending</h2>
                <p>
                    Sessions last 4 hours, so you'll be signed out in about a
                    minute. Save your work, then sign in again to continue.
                </p>
                <form method={'dialog'}>
                    <button type={'submit'}>OK</button>
                </form>
            </dialog>
        </>
    );
}

/** Opens `dialog` as a modal or closes it, doing nothing when it is already in that state. */
function toggleDialog(dialog: HTMLDialogElement, open: boolean): void {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
}
