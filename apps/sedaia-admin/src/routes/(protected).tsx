import { defineFileRoute } from '@solidjs/router/fs';
import { JSX } from '@solidjs/web';
import { useLocation, useNavigate } from '@solidjs/router';
import { createMemo } from 'solid-js';
import { invalidateCookie } from '@sedaia/cookies';
import { ApiError } from '@sedaia/api';
import { postLogout, requireUser } from '~/api';
import { paths } from '~/router';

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

    async function signOut() {
        try {
            await postLogout();
        } catch (error) {
            // 401: the session had already ended, which is what signing out wants anyway
            if (!(error instanceof ApiError && error.status === 401))
                throw error;
        }
        // TEST STUB cookies the login page still sets for routes/index.tsx
        invalidateCookie('authenticated');
        invalidateCookie('username');
        navigate(paths.login(), { replace: true });
    }

    return (
        <>
            <div class={'navbar'}>
                <span>{user().displayName}</span>
                <button type={'button'} onClick={signOut}>
                    Sign out
                </button>
            </div>
            {props.children}
        </>
    );
}
