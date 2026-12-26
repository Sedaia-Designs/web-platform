import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import type { AccountResponse } from '@sedaia/types/api/v2/responses';
import { createSignal, Show, useContext } from 'solid-js';
import {
    accountErrorMessage,
    cancelEmailChange,
    changeEmail,
    getAccount,
} from '~/api';
import { localDateTime } from '~/lib/dates';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

/** Longest email address, matching the API's check. */
const EMAIL_MAX_LENGTH = 254;

/**
 * Changes the account's email address, where its security notices go. Saving asks for the
 * password first, as the API needs a confirmation. The API then emails the new address a link
 * and tells the current one; the account keeps its address until the link is opened, so a
 * mistyped one never gets the notices. A pending address shows below, with Cancel.
 */
export default function EmailForm(props: {
    email: string | null;
    pendingEmail: AccountResponse['pendingEmail'];
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('EmailForm needs the StepUp provider');
    }

    // Follows the saved address whenever the account refetches, and holds edits in between
    const [email, setEmail] = createSignal(() => props.email ?? '');
    // Whether the last save's link went out; `undefined` before a save
    const [linkSent, setLinkSent] = createSignal<boolean>();
    const save = createRequest((address: string) =>
        stepUp.withConfirmation(() => changeEmail(address)),
    );
    const cancel = createRequest(cancelEmailChange);
    // Cancelling the password dialog leaves the form as it was, with no error
    const error = () => {
        const cause = save.error() ?? cancel.error();
        if (cause === undefined || isStepUpCancelled(cause)) return undefined;
        return accountErrorMessage(cause);
    };
    // The API stores addresses lowercased, so only a real change enables Save
    const normalized = () => email().trim().toLowerCase();
    const changed = () =>
        normalized() !== '' && normalized() !== (props.email ?? '');
    const busy = () => save.pending() || cancel.pending();

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (busy() || !changed()) return;
        setLinkSent(undefined);
        const result = await save.run(normalized());
        if (!result) return;
        setLinkSent(result.emailSent);
        revalidate(getAccount.key);
    }

    async function onCancel() {
        if (busy()) return;
        setLinkSent(undefined);
        const result = await cancel.run();
        if (!result) return;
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
                    disabled={busy()}
                    onInput={(e) => {
                        setLinkSent(undefined);
                        setEmail(e.currentTarget.value);
                    }}
                />
                <button type={'submit'} disabled={busy() || !changed()}>
                    Save
                </button>
            </div>
            <p class={'field-note'}>
                Where security notices are sent. You'll be asked for your
                password, then the new address gets a link to confirm it. Your
                address changes only once the link is opened.
            </p>
            <Show when={props.pendingEmail}>
                {(pending) => (
                    <div class={'account-inline'} role={'status'}>
                        <p class={'field-note'}>
                            Waiting for {pending().email} to be confirmed. The
                            link expires {localDateTime(pending().expiresAt)}.
                        </p>
                        <button
                            type={'button'}
                            disabled={busy()}
                            onClick={() => void onCancel()}
                        >
                            Cancel
                        </button>
                    </div>
                )}
            </Show>
            <Show when={error()}>
                {(message) => (
                    <p class={'form-error'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
            <Show when={linkSent() === true}>
                <p class={'form-status'} role={'status'}>
                    Check the new address for a link to confirm it.
                </p>
            </Show>
            <Show when={linkSent() === false}>
                <p class={'form-error'} role={'alert'}>
                    The confirmation link couldn't be sent. Save again later to
                    send a new one.
                </p>
            </Show>
        </form>
    );
}
