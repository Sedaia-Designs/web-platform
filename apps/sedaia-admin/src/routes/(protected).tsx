import { defineFileRoute } from '@solidjs/router/fs';
import { JSX } from '@solidjs/web';
import { revalidate, useLocation, useNavigate } from '@solidjs/router';
import { createMemo } from 'solid-js';
import { ApiError } from '@sedaia/api';
import { postLogout, requireUser } from '~/api';
import { paths } from '~/router';
import { createSessionState, SessionContext } from '~/session/context';
import SessionTimeout from '~/session/SessionTimeout';

/** The page to come back to after signing in again. */
const returnPath = (location: { pathname: string; search: string }) =>
    location.pathname + location.search;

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

    async function signOut() {
        try {
            await postLogout();
        } catch (error) {
            // 401: the session had already ended, which is what signing out wants anyway
            if (!(error instanceof ApiError && error.status === 401))
                throw error;
        }
        navigate(paths.login(), { replace: true });
        // Drop the cached session, so back navigation can't show a protected page from it
        revalidate(requireUser.key);
    }

    return (
        <SessionContext value={session}>
            <div class={'navbar'}>
                <span>{session.session().displayName}</span>
                <button type={'button'} onClick={signOut}>
                    Sign out
                </button>
            </div>
            {props.children}
            <SessionTimeout />
        </SessionContext>
    );
}
