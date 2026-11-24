import { defineFileRoute } from '@solidjs/router/fs';
import { JSX } from '@solidjs/web';
import { useNavigate } from '@solidjs/router';
import { onSettled, Show } from 'solid-js';
import { paths } from '../router';
import { invalidateCookie, readCookie } from '@sedaia/cookies';

// TEST STUB (AI-written, temporary): trusts the client-set `authenticated` cookie from the login
// placeholder. Replace with the server session check (requireUser) once /v2/admin/session is real.
const isAuthenticated = () =>
    typeof document !== 'undefined' && readCookie('authenticated') === 'true';

const serverRecognizesSession = () => {};

export const route = defineFileRoute('/', {
    // pattern only types params; the real path comes from the file
    // the session query that throws redirect(...)
});

interface ProtectedProps {
    children: JSX.Element;
}

// TODO: Write the proper authentication pipeline into this setup. Currently bypassed for the sake of development.
export default function Protected(props: ProtectedProps) {
    const navigate = useNavigate();
    const authed = isAuthenticated();

    // Without the cookie, send the visitor back to login once the page has rendered
    onSettled(() => {
        if (!authed) navigate(paths.login(), { replace: true });
    });

    function signOut() {
        invalidateCookie('authenticated');
        invalidateCookie('username');
        navigate(paths.login(), { replace: true });
    }

    // read requireUser() again here, and render props.children inside <Show when={user()}>
    return (
        <Show
            when={authed}
            fallback={<p role="status">Redirecting to login…</p>}
        >
            <div class={'navbar'}>
                <span>{readCookie('username')}</span>
                <button type={'button'} onClick={signOut}>
                    Sign out
                </button>
            </div>
            {props.children}
        </Show>
    );
}
