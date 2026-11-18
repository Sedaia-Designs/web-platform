import { Title } from '@solidjs/meta';
import { createSignal, Match, Show, Switch } from 'solid-js';
import { createRequest, errorMessage } from '@sedaia/api/solid';
import { postLogin, postMfa, type LoginNext } from '../../api/admin';
import { createCookie } from '@sedaia/cookies';
import { paths } from '../../router';
import { useNavigate } from '@solidjs/router';

export default function Login() {
    // Username and Password states for the form
    const [username, setUsername] = createSignal<string>('');
    const [password, setPassword] = createSignal<string>('');

    // The current sign-in step: the password form, then whatever the API says is next
    const [step, setStep] = createSignal<'password' | LoginNext>('password');
    const [mfaCode, setMfaCode] = createSignal<string>('');

    // Navigation
    const navigate = useNavigate();

    // Step 1, Password Auth
    const auth = createRequest(postLogin);
    const error = () => {
        const cause = auth.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    // Step 2, Passkey Auth
    const mfaAuth = createRequest(postMfa);
    const mfaMessage = () => mfaAuth.data()?.authenticated;
    const mfaError = () => {
        const cause = mfaAuth.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    /**
     * Handles password-based sign-in submission by preventing the default form submission,
     * running authentication with the current username and password values, and moving
     * to the step the API returns. The password is cleared once it has been accepted.
     *
     * @param e The submit event triggered by the sign-in form.
     * @return A promise that resolves when the authentication submission handling is complete.
     */
    async function submitPass(e: SubmitEvent) {
        e.preventDefault();
        const result = await auth.run(username(), password());
        if (!result) return;
        setPassword('');
        setStep(() => result.next);
    }

    /**
     * Returns to the password form, for steps this panel can't complete yet. The
     * pre-login session simply expires after five minutes.
     *
     * @param e The submit event triggered by the "Start over" form.
     */
    function startOver(e: SubmitEvent) {
        e.preventDefault();
        setStep(() => 'password');
    }

    /**
     * Handles submission of the MFA form, prevents the default submit behavior,
     * runs MFA authentication using the current MFA code, sets the authentication
     * cookie when the result is not authenticated, and displays an authentication alert.
     *
     * @param e The form submit event to handle.
     * @return A promise that resolves when the MFA submission flow has completed.
     */
    async function submitMfa(e: SubmitEvent): Promise<void> {
        e.preventDefault();
        const result = await mfaAuth.run(mfaCode());
        if (result?.authenticated) {
            createCookie({ name: 'authenticated', value: 'true' });
            createCookie({ name: 'username', value: 'Sakura' });
            navigate(paths.dashboard(), { replace: true });
        }
    }

    return (
        <main id={'login'}>
            <Title>Sedaia Designs - Management</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Sedaia Designs - Login</h1>

                    <Switch>
                        <Match when={step() === 'password'}>
                            <form onSubmit={submitPass}>
                                <div class={'text-contain'}>
                                    <label for={'username'}>Username: </label>
                                    <input
                                        type={'text'}
                                        name={'username'}
                                        id={'username'}
                                        placeholder={'Username'}
                                        autocomplete={'username'}
                                        value={username()}
                                        required={true}
                                        onInput={(e) =>
                                            setUsername(e.currentTarget.value)
                                        }
                                    />
                                </div>

                                <div class={'text-contain'}>
                                    <label for={'password'}>Password: </label>
                                    <input
                                        type={'password'}
                                        name={'password'}
                                        id={'password'}
                                        placeholder={'Password'}
                                        autocomplete={'current-password'}
                                        value={password()}
                                        required={true}
                                        onInput={(e) =>
                                            setPassword(e.currentTarget.value)
                                        }
                                    />
                                </div>

                                <input type={'submit'} value={'Login'} />
                            </form>

                            <Show when={error()}>
                                {(text) => <p role="alert">{text()}</p>}
                            </Show>
                        </Match>
                        <Match when={step() === 'password-reset'}>
                            <div class={'step-notice'}>
                                <p role="status">
                                    Your temporary password must be changed
                                    before you can continue. That step isn't
                                    available in this panel yet.
                                </p>
                                <form onSubmit={startOver}>
                                    <input
                                        type={'submit'}
                                        value={'Start over'}
                                    />
                                </form>
                            </div>
                        </Match>
                        <Match when={step() === 'enroll-passkey'}>
                            <div class={'step-notice'}>
                                <p role="status">
                                    Your account needs a passkey before you can
                                    continue. Passkey registration isn't
                                    available in this panel yet.
                                </p>
                                <form onSubmit={startOver}>
                                    <input
                                        type={'submit'}
                                        value={'Start over'}
                                    />
                                </form>
                            </div>
                        </Match>
                        {/* Placeholder until the passkey routes exist: the API's stub code check */}
                        <Match when={step() === 'check-passkey'}>
                            <form onSubmit={submitMfa}>
                                <div class={'text-contain'}>
                                    <label for={'mfaCode'}>
                                        Verification code:{' '}
                                    </label>
                                    <input
                                        type={'text'}
                                        inputmode={'numeric'}
                                        pattern={'[0-9]{6}'}
                                        maxlength={6}
                                        autocomplete={'one-time-code'}
                                        name={'mfaCode'}
                                        id={'mfaCode'}
                                        placeholder={'6-digit code'}
                                        value={mfaCode()}
                                        required={true}
                                        onInput={(e) =>
                                            setMfaCode(e.currentTarget.value)
                                        }
                                    />
                                </div>

                                <input type={'submit'} value={'Verify'} />
                            </form>

                            <p role="status" aria-live="polite">
                                <Show when={mfaMessage()}>
                                    {(text) => text()}
                                </Show>
                            </p>
                            <Show when={mfaError()}>
                                {(text) => <p role="alert">{text()}</p>}
                            </Show>
                        </Match>
                    </Switch>
                </div>

                <div class={'notice'}>
                    <p>
                        <strong>Restricted area.</strong> This system is for
                        authorized Sedaia Designs staff and partners only.
                        Sign-in attempts are logged.
                    </p>
                    <p>
                        Looking for the public site? Visit{' '}
                        <a class={'link'} href={'https://sedaia-designs.org'}>
                            sedaia-designs.org
                        </a>
                        .
                    </p>
                </div>
            </article>
        </main>
    );
}
