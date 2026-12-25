import { Title } from '@solidjs/meta';
import { createSignal, Match, onSettled, Show, Switch } from 'solid-js';
import { createRequest } from '@sedaia/api/solid';
import { LoginError, postInviteAccept, requireUser } from '~/api';
import type { LoginNext } from '@sedaia/types/api/v2/responses';
import { paths } from '~/router';
import { revalidate, useNavigate } from '@solidjs/router';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '~/lib/password';
import { requestError } from '~/lib/request';
import SetupSteps from '~/components/login/SetupSteps';
import LoginNotice from '~/components/login/LoginNotice';
import PrivacyLink from '~/components/login/PrivacyLink';

/**
 * Where an emailed invite link, `/invite#<token>`, lands. The invite is only sent once
 * the button is pressed, so a mail scanner that opens the link doesn't use it up.
 */
export default function Invite() {
    // `undefined` until the address has been read, `null` when it held no token
    const [token, setToken] = createSignal<string | null>();
    const [username, setUsername] = createSignal<string>('');

    // Accepting the invite, then the account setup steps; `'restart'` after "Start over"
    const [step, setStep] = createSignal<'accept' | 'restart' | LoginNext>(
        'accept',
    );
    const setupStep = () => {
        const current = step();
        return current === 'accept' || current === 'restart'
            ? undefined
            : current;
    };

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

    const accept = createRequest(postInviteAccept);
    const acceptError = requestError(accept);
    // A refused invite can't be retried; other failures can
    const refused = () => {
        const cause = accept.error();
        return cause instanceof LoginError && cause.status === 401;
    };

    const navigate = useNavigate();

    /** Finishes signing in once a passkey step has answered the signed-in session. */
    function signedIn(): void {
        // Drop any cached signed-out answer, so the Dashboard layout asks again
        revalidate(requireUser.key);
        navigate(String(paths.dashboard()), { replace: true });
    }

    /**
     * Accepts the invite, then moves to the step the API returns.
     *
     * @param e The submit event triggered by the "Set up your account" form.
     * @return A promise that resolves when the API has answered.
     */
    async function submitAccept(e: SubmitEvent): Promise<void> {
        e.preventDefault();
        const current = token();
        if (!current) return;
        const result = await accept.run(current);
        if (!result) return;
        setUsername(result.username);
        setStep(() => result.next);
    }

    /**
     * The invite is used up by now, so there is nothing to start over: says where to
     * go instead.
     *
     * @param e The submit event triggered by the "Start over" form.
     */
    function startOver(e: SubmitEvent) {
        e.preventDefault();
        setStep(() => 'restart');
    }

    return (
        <main id={'login'}>
            <Title>Sedaia Designs - Management</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Sedaia Designs - Account Setup</h1>

                    <Switch>
                        <Match when={step() === 'accept'}>
                            <Show
                                when={token() !== null && !refused()}
                                fallback={
                                    <p class={'message'} role={'alert'}>
                                        {acceptError() ??
                                            'This invite link is invalid or has expired. Ask the person who invited you to send a new one.'}
                                    </p>
                                }
                            >
                                <Show when={token()}>
                                    <form onSubmit={submitAccept}>
                                        <p>
                                            You have been invited. Next, you
                                            will choose a password and create a
                                            passkey.
                                        </p>
                                        <input
                                            type={'submit'}
                                            value={
                                                accept.pending()
                                                    ? 'Setting up…'
                                                    : 'Set up your account'
                                            }
                                            disabled={accept.pending()}
                                        />
                                    </form>
                                    <Show when={acceptError()}>
                                        {(text) => (
                                            <p role={'alert'}>{text()}</p>
                                        )}
                                    </Show>
                                </Show>
                            </Show>
                        </Match>
                        <Match when={step() === 'restart'}>
                            <p class={'message'}>
                                This invite link can't be used again. If you
                                already chose a password,{' '}
                                <a class={'link'} href={String(paths.login())}>
                                    sign in
                                </a>
                                . Otherwise, ask the person who invited you to
                                send a new one.
                            </p>
                        </Match>
                    </Switch>
                    <SetupSteps
                        step={setupStep()}
                        username={username()}
                        resetIntro={`Choose a password of ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters for your account, ${username()}.`}
                        onStep={setStep}
                        onSignedIn={signedIn}
                        onStartOver={startOver}
                    />
                    <PrivacyLink />
                </div>

                <LoginNotice />
            </article>
        </main>
    );
}
