import { Title } from '@solidjs/meta';
import { createSignal, onSettled, Show } from 'solid-js';
import { createRequest } from '@sedaia/api/solid';
import { getSession, postLogin, requireUser } from '~/api';
import type { LoginNext } from '@sedaia/types/api/v2/responses';
import { paths } from '~/router';
import { revalidate, useNavigate, useSearchParams } from '@solidjs/router';
import { safeRedirect } from '~/lib/redirect';
import { requestError } from '~/lib/request';
import PasswordStep from '~/components/login/PasswordStep';
import SetupSteps from '~/components/login/SetupSteps';
import LoginNotice from '~/components/login/LoginNotice';
import PrivacyLink from '~/components/login/PrivacyLink';

export default function Login() {
    // Username and Password states for the form
    const [username, setUsername] = createSignal<string>('');
    const [password, setPassword] = createSignal<string>('');

    // The current sign-in step: the password form, then whatever the API says is next
    const [step, setStep] = createSignal<'password' | LoginNext>('password');
    const setupStep = () => {
        const current = step();
        return current === 'password' ? undefined : current;
    };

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
    const error = requestError(auth);

    /** Finishes signing in once a passkey step has answered the signed-in session. */
    function signedIn(): void {
        // Drop any cached signed-out answer, so the Dashboard layout asks again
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

    return (
        <main id={'login'}>
            <Title>Sedaia Designs - Management</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Sedaia Designs - Login</h1>

                    <Show when={step() === 'password'}>
                        <PasswordStep
                            username={username()}
                            onUsername={setUsername}
                            password={password()}
                            onPassword={setPassword}
                            error={error()}
                            onSubmit={submitPass}
                        />
                    </Show>
                    <SetupSteps
                        step={setupStep()}
                        username={username()}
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
