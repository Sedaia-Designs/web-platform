import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import { createSignal, Show, useContext } from 'solid-js';
import { accountErrorMessage, changeEmail, getAccount } from '~/api';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

/** Longest email address, matching the API's check. */
const EMAIL_MAX_LENGTH = 254;

/**
 * Changes the account's email address, where its security notices go. Saving asks for the
 * password first, as the API needs a confirmation; the API then emails both the old address and
 * the new one.
 */
export default function EmailForm(props: { email: string | null }) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('EmailForm needs the StepUp provider');
    }

    // Follows the saved address whenever the account refetches, and holds edits in between
    const [email, setEmail] = createSignal(() => props.email ?? '');
    const [saved, setSaved] = createSignal(false);
    const save = createRequest((address: string) =>
        stepUp.withConfirmation(() => changeEmail(address)),
    );
    // Cancelling the password dialog leaves the form as it was, with no error
    const error = () => {
        const cause = save.error();
        if (cause === undefined || isStepUpCancelled(cause)) return undefined;
        return accountErrorMessage(cause);
    };
    // The API stores addresses lowercased, so only a real change enables Save
    const normalized = () => email().trim().toLowerCase();
    const changed = () =>
        normalized() !== '' && normalized() !== (props.email ?? '');

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (save.pending() || !changed()) return;
        setSaved(false);
        const result = await save.run(normalized());
        if (!result) return;
        setSaved(true);
        revalidate(getAccount.key);
    }

    return (
        <form class={'account-form'} onSubmit={onSubmit}>
            <label for={'account-email'}>Email</label>
            <div class={'account-inline'}>
                <input
                    id={'account-email'}
                    type={'email'}
                    value={email()}
                    maxlength={EMAIL_MAX_LENGTH}
                    autocomplete={'email'}
                    placeholder={props.email === null ? 'None' : undefined}
                    required
                    disabled={save.pending()}
                    onInput={(e) => {
                        setSaved(false);
                        setEmail(e.currentTarget.value);
                    }}
                />
                <button type={'submit'} disabled={save.pending() || !changed()}>
                    Save
                </button>
            </div>
            <p class={'field-note'}>
                Where security notices are sent. You'll be asked for your
                password, and both the old and new address get an email about
                the change.
            </p>
            <Show when={error()}>
                {(message) => (
                    <p class={'form-error'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
            <Show when={saved()}>
                <p class={'form-status'} role={'status'}>
                    Email saved.
                </p>
            </Show>
        </form>
    );
}
