import { Title } from '@solidjs/meta';
import { createSignal, Match, onSettled, Show, Switch } from 'solid-js';
import { createRequest, errorMessage } from '@sedaia/api/solid';
import {
    getSession,
    postEnrollPasskey,
    postLogin,
    postPasskeyLogin,
    postPasswordReset,
    requireUser,
} from '~/api';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '~/types';
import type { LoginNext } from '@sedaia/types/api/v2/responses';
import { paths } from '~/router';
import { revalidate, useNavigate, useSearchParams } from '@solidjs/router';
import { safeRedirect } from '~/session/redirect';
import '../../styles/login.scss';

export default function Login() {
    // Username and Password states for the form
    const [username, setUsername] = createSignal<string>('');
    const [password, setPassword] = createSignal<string>('');

    // The current sign-in step: the password form, then whatever the API says is next
    const [step, setStep] = createSignal<'password' | LoginNext>('password');

    // Navigation: back to the page that sent the user here, when it is on this site
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const redirectTarget = () =>
        safeRedirect(searchParams.redirect) ?? String(paths.dashboard());

    // Already signed in: skip the form. A 401 is the normal answer here, so any
    // failure just leaves the form in place
    onSettled(() => {
        getSession().then(
            () => navigate(redirectTarget(), { replace: true }),
            () => undefined,
        );
    });

    // Password step
    const auth = createRequest(postLogin);
    const error = () => {
        const cause = auth.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    // Temporary password reset step
    const [newPassword, setNewPassword] = createSignal<string>('');
    const [confirmPassword, setConfirmPassword] = createSignal<string>('');
    const [mismatch, setMismatch] = createSignal(false);
    const reset = createRequest(postPasswordReset);
    const resetError = () => {
        if (mismatch()) return 'The passwords do not match.';
        const cause = reset.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    // Passkey step
    const passkeyAuth = createRequest(postPasskeyLogin);
    const passkeyError = () => {
        const cause = passkeyAuth.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    // First passkey enrollment step
    const enroll = createRequest(postEnrollPasskey);
    const enrollError = () => {
        const cause = enroll.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    /** Finishes signing in once a passkey step has answered the signed-in session. */
    function signedIn(): void {
        // Drop any cached signed-out answer, so the protected layout asks again
        revalidate(requireUser.key);
        navigate(redirectTarget(), { replace: true });
    }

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
     * Replaces the temporary password with the one typed twice, then moves to the
     * step the API returns. Both fields are cleared once the API has accepted it.
     *
     * @param e The submit event triggered by the password reset form.
     * @return A promise that resolves when the reset has finished.
     */
    async function submitReset(e: SubmitEvent): Promise<void> {
        e.preventDefault();
        if (newPassword() !== confirmPassword()) {
            setMismatch(true);
            return;
        }
        setMismatch(false);
        const result = await reset.run(newPassword());
        if (!result) return;
        setNewPassword('');
        setConfirmPassword('');
        setStep(() => result.next);
    }

    /**
     * Returns to the password form, for steps this panel can't complete yet or a
     * passkey step whose pre-login session ran out. That session simply expires
     * after five minutes.
     *
     * @param e The submit event triggered by the "Start over" form.
     */
    function startOver(e: SubmitEvent) {
        e.preventDefault();
        setStep(() => 'password');
    }

    /**
     * Runs the passkey step: fetches a challenge, opens the browser's passkey
     * prompt and sends its answer back. Started from a button, because Safari
     * only opens the prompt after a user gesture.
     *
     * @param e The submit event triggered by the passkey form.
     * @return A promise that resolves when the passkey sign-in has finished.
     */
    async function submitPasskey(e: SubmitEvent): Promise<void> {
        e.preventDefault();
        const result = await passkeyAuth.run();
        if (result) signedIn();
    }

    /**
     * Runs the first passkey enrollment: fetches registration options, opens the
     * browser's passkey creation prompt and sends its answer back. Started from a
     * button, because Safari only opens the prompt after a user gesture.
     *
     * @param e The submit event triggered by the enrollment form.
     * @return A promise that resolves when the enrollment has finished.
     */
    async function submitEnroll(e: SubmitEvent): Promise<void> {
        e.preventDefault();
        const result = await enroll.run();
        if (result) signedIn();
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
                            <form onSubmit={submitReset}>
                                <p>
                                    Your temporary password must be changed
                                    before you can continue. Choose a new one of{' '}
                                    {PASSWORD_MIN_LENGTH} to{' '}
                                    {PASSWORD_MAX_LENGTH} characters.
                                </p>

                                {/* Lets password managers save the new password under the right account */}
                                <input
                                    type={'text'}
                                    name={'username'}
                                    autocomplete={'username'}
                                    value={username()}
                                    readonly={true}
                                    hidden={true}
                                />

                                <div class={'text-contain'}>
                                    <label for={'newPassword'}>
                                        New password:{' '}
                                    </label>
                                    <input
                                        type={'password'}
                                        name={'newPassword'}
                                        id={'newPassword'}
                                        placeholder={'New password'}
                                        autocomplete={'new-password'}
                                        minlength={PASSWORD_MIN_LENGTH}
                                        maxlength={PASSWORD_MAX_LENGTH}
                                        value={newPassword()}
                                        required={true}
                                        onInput={(e) =>
                                            setNewPassword(
                                                e.currentTarget.value,
                                            )
                                        }
                                    />
                                </div>

                                <div class={'text-contain'}>
                                    <label for={'confirmPassword'}>
                                        Confirm password:{' '}
                                    </label>
                                    <input
                                        type={'password'}
                                        name={'confirmPassword'}
                                        id={'confirmPassword'}
                                        placeholder={'Confirm password'}
                                        autocomplete={'new-password'}
                                        minlength={PASSWORD_MIN_LENGTH}
                                        maxlength={PASSWORD_MAX_LENGTH}
                                        value={confirmPassword()}
                                        required={true}
                                        onInput={(e) =>
                                            setConfirmPassword(
                                                e.currentTarget.value,
                                            )
                                        }
                                    />
                                </div>

                                <input
                                    type={'submit'}
                                    value={
                                        reset.pending()
                                            ? 'Changing password…'
                                            : 'Change password'
                                    }
                                    disabled={reset.pending()}
                                />
                            </form>
                            <form onSubmit={startOver}>
                                <input type={'submit'} value={'Start over'} />
                            </form>

                            <Show when={resetError()}>
                                {(text) => <p role="alert">{text()}</p>}
                            </Show>
                        </Match>
                        <Match when={step() === 'enroll-passkey'}>
                            <form onSubmit={submitEnroll}>
                                <p>
                                    Your account needs a passkey before you can
                                    continue. Your browser will ask you to
                                    create one, saved on this device, in your
                                    password manager or on a security key. You
                                    will use it each time you sign in.
                                </p>
                                <input
                                    type={'submit'}
                                    value={
                                        enroll.pending()
                                            ? 'Waiting for passkey…'
                                            : 'Create passkey'
                                    }
                                    disabled={enroll.pending()}
                                />
                            </form>
                            <form onSubmit={startOver}>
                                <input type={'submit'} value={'Start over'} />
                            </form>

                            <Show when={enrollError()}>
                                {(text) => <p role="alert">{text()}</p>}
                            </Show>
                        </Match>
                        <Match when={step() === 'check-passkey'}>
                            <form onSubmit={submitPasskey}>
                                <p>
                                    Confirm it's you with your passkey or
                                    security key.
                                </p>
                                <input
                                    type={'submit'}
                                    value={
                                        passkeyAuth.pending()
                                            ? 'Waiting for passkey…'
                                            : 'Use passkey'
                                    }
                                    disabled={passkeyAuth.pending()}
                                />
                            </form>
                            <form onSubmit={startOver}>
                                <input type={'submit'} value={'Start over'} />
                            </form>

                            <Show when={passkeyError()}>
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
