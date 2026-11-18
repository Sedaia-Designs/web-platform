import { useNavigate } from '@solidjs/router';
import { onSettled } from 'solid-js';
import { readCookie } from '@sedaia/cookies';
import { paths } from '../router';

// TEST STUB (AI-written, temporary): same client-cookie check as (protected).tsx. Replace with the
// server session check (requireUser) once /v2/admin/session is real.
const isAuthenticated = () =>
    typeof document !== 'undefined' && readCookie('authenticated') === 'true';

/** The bare `/` has no page of its own: signed-in users go to the dashboard, everyone else to login. */
export default function Index() {
    const navigate = useNavigate();

    onSettled(() => {
        navigate(isAuthenticated() ? paths.dashboard() : paths.login(), {
            replace: true,
        });
    });

    return <p role="status">Redirecting…</p>;
}
