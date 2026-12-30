import { Title } from '@solidjs/meta';
import { createSignal, onSettled, Show } from 'solid-js';
import { createRequest } from '@sedaia/api/solid';
import { LoginError, postEmailConfirm } from '~/api';
import { paths } from '~/router';
import { requestError } from '~/lib/request';
import LoginNotice from '~/components/login/LoginNotice';
import PrivacyLink from '~/components/login/PrivacyLink';

/**
 * Where the link emailed to a new address, `/confirm-email#<token>`, lands. The address only
 * changes once the button is pressed, so a mail scanner that opens the link doesn't confirm it.
 * It needs no session, so it works in whichever browser the email is opened in.
 */
export default function ConfirmEmail() {
    // `undefined` until the address has been read, `null` when it held no token
    const [token, setToken] = createSignal<string | null>();
    const [done, setDone] = createSignal(false);

    // Keep the token in memory only, out of the address bar and history
    onSettled(() => {
        const { hash, pathname, search } = window.location;
        setToken(hash.slice(1) || null);
        if (hash) {
            window.history.replaceState(
                window.history.state,
                '',
                pathname + search,
            );
        }
    });

    // Answers `true`, so a run that went through can be told from one that failed
    const confirm = createRequest(async (current: string) => {
        await postEmailConfirm(current);
        return true;
    });
    const confirmError = requestError(confirm);
    // A refused link can't be retried; other failures can
    const refused = () => {
        const cause = confirm.error();
        return cause instanceof LoginError && cause.status === 401;
    };

    async function submit(e: SubmitEvent): Promise<void> {
        e.preventDefault();
        const current = token();
        if (!current || confirm.pending()) return;
        if (await confirm.run(current)) setDone(true);
    }

    return (
        <main id={'login'}>
            <Title>Confirm your email - Sedaia Designs</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Sedaia Designs - Confirm Email</h1>

                    <Show
                        when={!done()}
                        fallback={
                            <p class={'message'} role={'status'}>
                                Your email address is confirmed. Security
                                notices now go to it.{' '}
                                <a class={'link'} href={String(paths.login())}>
                                    Sign in
                                </a>
                            </p>
                        }
                    >
                        <Show
                            when={token() !== null && !refused()}
                            fallback={
                                <p class={'message'} role={'alert'}>
                                    {confirmError() ??
                                        'This link is invalid or has expired. Enter the address again on your account page to get a new one.'}
                                </p>
                            }
                        >
                            <Show when={token()}>
                                <form onSubmit={submit}>
                                    <p>
                                        Confirm that this is your address, and
                                        your account's security notices will be
                                        sent here.
                                    </p>
                                    <input
                                        type={'submit'}
                                        value={
                                            confirm.pending()
                                                ? 'Confirming…'
                                                : 'Confirm this address'
                                        }
                                        disabled={confirm.pending()}
                                    />
                                </form>
                                <Show when={confirmError()}>
                                    {(text) => <p role={'alert'}>{text()}</p>}
                                </Show>
                            </Show>
                        </Show>
                    </Show>
                    <PrivacyLink />
                </div>

                <LoginNotice />
            </article>
        </main>
    );
}
