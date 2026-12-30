import { createSignal, Match, Switch } from 'solid-js';
import { createRequest } from '@sedaia/api/solid';
import type { LoginNext } from '@sedaia/types/api/v2/responses';
import { postEnrollPasskey, postPasskeyLogin, postPasswordReset } from '~/api';
import { requestError } from '~/lib/request';
import PasswordResetStep from '~/components/login/PasswordResetStep';
import PasskeyStep from '~/components/login/PasskeyStep';

/**
 * The steps after the first one, on the login and invite pages: the password reset,
 * then enrolling or checking a passkey. Shows nothing while `step` is `undefined`,
 * and keeps what was typed for the page's lifetime.
 */
export default function SetupSteps(props: {
    step: LoginNext | undefined;
    /** The account being set up or signed in to. */
    username: string;
    /** Replaces the password reset step's explanation. */
    resetIntro?: string;
    /** The API has answered the step that comes next. */
    onStep: (step: LoginNext) => void;
    /** A passkey step has answered the signed-in session. */
    onSignedIn: () => void;
    onStartOver: (e: SubmitEvent) => void;
}) {
    // Temporary password reset step
    const [newPassword, setNewPassword] = createSignal<string>('');
    const [confirmPassword, setConfirmPassword] = createSignal<string>('');
    const [mismatch, setMismatch] = createSignal(false);
    const reset = createRequest(postPasswordReset);
    const resetRequestError = requestError(reset);
    const resetError = () =>
        mismatch() ? 'The passwords do not match.' : resetRequestError();

    // Passkey step
    const passkeyAuth = createRequest(postPasskeyLogin);
    const passkeyError = requestError(passkeyAuth);

    // First passkey enrollment step
    const enroll = createRequest(postEnrollPasskey);
    const enrollError = requestError(enroll);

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
        props.onStep(result.next);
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
        if (result) props.onSignedIn();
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
        if (result) props.onSignedIn();
    }

    return (
        <Switch>
            <Match when={props.step === 'password-reset'}>
                <PasswordResetStep
                    username={props.username}
                    intro={props.resetIntro}
                    newPassword={newPassword()}
                    onNewPassword={setNewPassword}
                    confirmPassword={confirmPassword()}
                    onConfirmPassword={setConfirmPassword}
                    pending={reset.pending()}
                    error={resetError()}
                    onSubmit={submitReset}
                    onStartOver={props.onStartOver}
                />
            </Match>
            <Match when={props.step === 'enroll-passkey'}>
                <PasskeyStep
                    mode={'enroll'}
                    pending={enroll.pending()}
                    error={enrollError()}
                    onSubmit={submitEnroll}
                    onStartOver={props.onStartOver}
                />
            </Match>
            <Match when={props.step === 'check-passkey'}>
                <PasskeyStep
                    mode={'check'}
                    pending={passkeyAuth.pending()}
                    error={passkeyError()}
                    onSubmit={submitPasskey}
                    onStartOver={props.onStartOver}
                />
            </Match>
        </Switch>
    );
}
