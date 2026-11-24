import { useNavigate } from '@solidjs/router';
import { createSignal, onSettled, Show } from 'solid-js';
import { ApiError, errorMessage } from '@sedaia/api';
import { getSession } from '~/api';
import { paths } from '../router';

/** The bare `/` has no page of its own: signed-in users go to the dashboard, everyone else to login. */
export default function Index() {
    const navigate = useNavigate();
    const [error, setError] = createSignal<string>();

    onSettled(() => {
        getSession().then(
            () => navigate(paths.dashboard(), { replace: true }),
            (cause: unknown) => {
                if (cause instanceof ApiError && cause.status === 401) {
                    navigate(paths.login(), { replace: true });
                } else {
                    setError(errorMessage(cause));
                }
            },
        );
    });

    return (
        <Show when={error()} fallback={<p role="status">Redirecting…</p>}>
            {(text) => <p role="alert">{text()}</p>}
        </Show>
    );
}
