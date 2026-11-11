import { Title } from '@solidjs/meta';
import { createSignal, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { fetchAdminStatus } from '../api/admin';

export default function Home() {
    const [pending, setPending] = createSignal(false);
    const [message, setMessage] = createSignal<string>();
    const [error, setError] = createSignal<string>();

    async function auth() {
        setPending(true);
        setError(undefined);
        setMessage(undefined);
        try {
            const response = await fetchAdminStatus();
            setMessage(response.message);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setPending(false);
        }
    }

    return (
        <main>
            <Title>Admin Sign In</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Admin Sign in</h1>

                    <button onClick={auth} disabled={pending()}>
                        <IconBundle name="passkey" />
                        Sign in with Passkey
                    </button>

                    <p role="status" aria-live="polite">
                        <Show when={message()}>{(text) => text()}</Show>
                    </p>
                    <Show when={error()}>
                        {(text) => <p role="alert">{text()}</p>}
                    </Show>
                </div>

                <div class={'notice'}>
                    <p>This page is not designed for public access.</p>
                    <p>
                        For the public site, please visit{' '}
                        <a class={'link'} href={'https://sedaia-designs.org'}>
                            sedaia-designs.org
                        </a>
                    </p>
                </div>
            </article>
        </main>
    );
}
