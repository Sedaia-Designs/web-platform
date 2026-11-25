import { defineFileRoute } from '@solidjs/router/fs';
import { JSX } from '@solidjs/web';
import { revalidate, useLocation, useNavigate } from '@solidjs/router';
import { createMemo, onSettled, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { isUnauthorized, postLogout, requireUser } from '~/api';
import { paths } from '~/router';
import { postSessionMessage } from '~/session/channel';
import { createSessionState, SessionContext } from '~/session/context';
import { returnPath } from '~/session/redirect';
import SessionTimeout from '~/session/SessionTimeout';
import { StepUp } from '~/step-up';
import { activeElevation, formatClock } from '~/session/timing';
import '../styles/dashboard.scss';

export const route = defineFileRoute('/', {
    // pattern only types params; the real path comes from the file
    // Starts the session check before the layout renders, or on link hover
    preload: ({ location }) => requireUser(returnPath(location)),
});

interface ProtectedProps {
    children: JSX.Element;
}

/** Every page in this group needs a signed-in session; without one, requireUser redirects to login. */
export default function Protected(props: ProtectedProps) {
    const navigate = useNavigate();
    const location = useLocation();
    const user = createMemo(() => requireUser(returnPath(location)));
    const session = createSessionState(user);
    // Clears itself when the elevation ends: SessionTimeout's timer moves `now` then
    const elevatedUntil = createMemo(() =>
        activeElevation(session.deadlines().elevatedUntil, session.now()),
    );

    async function signOut() {
        try {
            await postLogout();
        } catch (error) {
            // 401: the session had already ended, which is what signing out wants anyway
            if (!isUnauthorized(error)) throw error;
        }
        // The other tabs leave their protected pages too
        postSessionMessage({ type: 'signed-out' });
        navigate(paths.login(), { replace: true });
    }

    // Drop the cached session once this layout has gone (sign-out or expiry), so back navigation
    // can't show a protected page from it. Revalidating while the layout is still mounted would
    // refetch requireUser for the page being left, whose 401 redirects to /login?redirect=<it>.
    onSettled(() => () => revalidate(requireUser.key));

    return (
        <SessionContext value={session}>
            <div class={'navbar'}>
                <span>{session.session().displayName}</span>
                <Show when={elevatedUntil()}>
                    {(until) => (
                        <span class={'navbar-elevation'}>
                            Elevated until {formatClock(until())}
                        </span>
                    )}
                </Show>
                <button
                    type={'button'}
                    onClick={signOut}
                    aria-label={'Sign out'}
                    title={'Sign out'}
                >
                    <IconBundle name={'sign-out'} />
                </button>
            </div>
            <StepUp>{props.children}</StepUp>
            <SessionTimeout />
        </SessionContext>
    );
}
