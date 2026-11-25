import { defineFileRoute } from '@solidjs/router/fs';
import { JSX } from '@solidjs/web';
import { revalidate, useLocation, useNavigate } from '@solidjs/router';
import { createMemo, createSignal, onSettled, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { isUnauthorized, postLogout, requireUser } from '~/api';
import { paths } from '~/router';
import { postSessionMessage } from '~/session/channel';
import { createSessionState, SessionContext } from '~/session/context';
import { returnPath } from '~/session/redirect';
import SessionTimeout from '~/session/SessionTimeout';
import { StepUp } from '~/step-up';
import { activeElevation, formatClock } from '~/session/timing';
import Breadcrumbs from '~/components/Breadcrumbs';
import NavShelf from '~/components/NavShelf';
import { createToolHistory, ToolHistoryContext } from '~/tool-history';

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
    const toolHistory = createToolHistory(() => session.session().username);

    async function signOut() {
        try {
            await postLogout();
        } catch (error) {
            // 401: the session had already ended, which is what signing out wants anyway
            if (!isUnauthorized(error)) throw error;
        }
        // Clearing storage also clears the shelf in the other tabs, through the storage event
        toolHistory.clear();
        // The other tabs leave their protected pages too
        postSessionMessage({ type: 'signed-out' });
        navigate(paths.login(), { replace: true });
    }

    // Drop the cached session once this layout has gone (sign-out or expiry), so back navigation
    // can't show a protected page from it. Revalidating while the layout is still mounted would
    // refetch requireUser for the page being left, whose 401 redirects to /login?redirect=<it>.
    onSettled(() => () => revalidate(requireUser.key));

    // region Sidebar Logic
    const [isNavShelfOpen, toggleNavShelf] = createSignal(false);
    // endregion

    return (
        <SessionContext value={session}>
            <ToolHistoryContext value={toolHistory}>
                <div class={'page-ribbon'}>
                    <div class={'left'}>
                        <button
                            type={'button'}
                            onClick={() => toggleNavShelf(!isNavShelfOpen())}
                            aria-controls={'navigation-shelf'}
                            aria-expanded={isNavShelfOpen() ? 'true' : 'false'}
                            aria-label={'open-navigation'}
                            title={'open-navigation'}
                        >
                            <IconBundle name={'hamburger'} />
                        </button>
                    </div>
                    <div class={'center'}>
                        <Breadcrumbs />
                    </div>
                    <div class={'right'}>
                        <Show when={elevatedUntil()}>
                            {(until) => (
                                <span class={'navbar-elevation'}>
                                    Elevated until {formatClock(until())}
                                </span>
                            )}
                        </Show>
                        <span>{session.session().displayName}</span>
                        <button
                            type={'button'}
                            onClick={signOut}
                            aria-label={'Sign out'}
                            title={'Sign out'}
                            class={'sign-out'}
                        >
                            <IconBundle name={'sign-out'} />
                        </button>
                    </div>
                </div>
                <main class={'route-container'}>
                    {/* inert while closed: off-screen links can't be tabbed to, selected, or read out */}
                    <NavShelf isOpen={isNavShelfOpen()} />
                    <StepUp>{props.children}</StepUp>
                </main>
                <SessionTimeout />
            </ToolHistoryContext>
        </SessionContext>
    );
}
