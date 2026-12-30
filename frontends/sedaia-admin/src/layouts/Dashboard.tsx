import {
    revalidate,
    type RouteSectionProps,
    useLocation,
    useNavigate,
} from '@solidjs/router';
import { createMemo, createSignal, Errored, onSettled } from 'solid-js';
import { isUnauthorized, postLogout, requireUser } from '~/api';
import { paths } from '~/router';
import { returnPath } from '~/lib/redirect';
import {
    activeElevation,
    createSessionState,
    postSessionMessage,
    SessionContext,
} from '~/lib/session';
import SessionTimeout from '~/components/session/SessionTimeout';
import StepUp from '~/components/step-up/StepUp';
import PageRibbon from '~/components/dashboard/PageRibbon';
import NavShelf from '~/components/dashboard/NavShelf';
import PageError from '~/components/dashboard/PageError';
import { createToolHistory, ToolHistoryContext } from '~/lib/tool-history';

/**
 * The layout of every page under /dashboard. Each needs a signed-in session; without one,
 * requireUser redirects to login. Its route in router.ts starts the same check in `preload`.
 */
export default function Dashboard(props: RouteSectionProps) {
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
                <PageRibbon
                    isNavShelfOpen={isNavShelfOpen()}
                    onToggleNavShelf={() => toggleNavShelf(!isNavShelfOpen())}
                    elevatedUntil={elevatedUntil()}
                    displayName={session.session().displayName}
                    onSignOut={signOut}
                />
                <main class={'route-container'}>
                    {/* inert while closed: off-screen links can't be tabbed to, selected, or read out */}
                    <NavShelf
                        isOpen={isNavShelfOpen()}
                        onClose={() => toggleNavShelf(false)}
                    />
                    <StepUp>
                        {/* A page that fails, such as one whose data didn't load, shows why
                            here, keeping the ribbon and shelf to move on with */}
                        <Errored
                            fallback={(error, reset) => (
                                <PageError error={error()} reset={reset} />
                            )}
                        >
                            {props.children}
                        </Errored>
                    </StepUp>
                </main>
                <SessionTimeout />
            </ToolHistoryContext>
        </SessionContext>
    );
}
