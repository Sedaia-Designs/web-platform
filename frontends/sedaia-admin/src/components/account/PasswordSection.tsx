import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import { createSignal, Show } from 'solid-js';
import {
    accountErrorMessage,
    changePassword,
    listAccountSessions,
} from '~/api';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '~/lib/password';
import { requestError } from '~/lib/request';

/**
 * Changes the password: the current one, then the new one twice. The API signs out every other
 * session on success, so the sessions list refreshes.
 */
export default function PasswordSection(props: {
    /** The account's username, so password managers save the new password under it. */
    username: string;
}) {
    const [current, setCurrent] = createSignal('');
    const [next, setNext] = createSignal('');
    const [confirm, setConfirm] = createSignal('');
    const [problem, setProblem] = createSignal<string>();
    const [done, setDone] = createSignal(false);
    const change = createRequest(
        (currentPassword: string, newPassword: string) =>
            changePassword(currentPassword, newPassword).then(() => true),
    );
    const error = requestError(change, accountErrorMessage);

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (change.pending()) return;
        setDone(false);
        if (next() !== confirm()) {
            setProblem('The new passwords do not match.');
            return;
        }
        setProblem(undefined);
        const result = await change.run(current(), next());
        if (!result) return;
        setCurrent('');
        setNext('');
        setConfirm('');
        setDone(true);
        revalidate(listAccountSessions.key);
    }

    return (
        <section
            class={'page-panel account-panel'}
            aria-labelledby={'account-password'}
        >
            <h2 id={'account-password'}>Password</h2>
            <form class={'account-form'} onSubmit={onSubmit}>
                {/* Lets password managers save the new password under the right account */}
                <input
                    type={'text'}
                    name={'username'}
                    autocomplete={'username'}
                    value={props.username}
                    readonly
                    hidden
                />
                <label for={'account-current-password'}>Current password</label>
                <input
                    id={'account-current-password'}
                    type={'password'}
                    autocomplete={'current-password'}
                    maxlength={PASSWORD_MAX_LENGTH}
                    value={current()}
                    required
                    disabled={change.pending()}
                    onInput={(e) => setCurrent(e.currentTarget.value)}
                />
                <label for={'account-new-password'}>New password</label>
                <input
                    id={'account-new-password'}
                    type={'password'}
                    autocomplete={'new-password'}
                    minlength={PASSWORD_MIN_LENGTH}
                    maxlength={PASSWORD_MAX_LENGTH}
                    value={next()}
                    required
                    disabled={change.pending()}
                    onInput={(e) => setNext(e.currentTarget.value)}
                />
                <label for={'account-confirm-password'}>
                    Confirm new password
                </label>
                <input
                    id={'account-confirm-password'}
                    type={'password'}
                    autocomplete={'new-password'}
                    minlength={PASSWORD_MIN_LENGTH}
                    maxlength={PASSWORD_MAX_LENGTH}
                    value={confirm()}
                    required
                    disabled={change.pending()}
                    onInput={(e) => setConfirm(e.currentTarget.value)}
                />
                <p class={'field-note'}>
                    {PASSWORD_MIN_LENGTH} to {PASSWORD_MAX_LENGTH} characters.
                    Changing it signs out your other sessions.
                </p>
                <Show when={problem() ?? error()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>
                <Show when={done()}>
                    <p class={'form-status'} role={'status'}>
                        Password changed. Your other sessions were signed out.
                    </p>
                </Show>
                <div class={'account-actions'}>
                    <button type={'submit'} disabled={change.pending()}>
                        Change password
                    </button>
                </div>
            </form>
        </section>
    );
}
