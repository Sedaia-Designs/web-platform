import { createRequest } from '@sedaia/api/solid';
import type { AccountPasskey } from '@sedaia/types/api/v2/responses';
import { createSignal, createUniqueId, untrack, useContext } from 'solid-js';
import { accountErrorMessage, removePasskey } from '~/api';
import { passkeyLabel } from '~/lib/account';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

/**
 * Asks before removing a passkey, then removes it behind the step-up the API asks for: the
 * security key, or the password for an account without one.
 */
export default function RemovePasskeyDialog(props: {
    passkey: AccountPasskey;
    /** Receives the function that opens the dialog, once, for the row's Remove button. */
    bindOpen: (open: () => void) => void;
    /** Called once the passkey is removed, so the list revalidates. */
    onDone: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('RemovePasskeyDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `passkey-remove-title-${createUniqueId()}`;
    const remove = createRequest(() =>
        stepUp
            .withStepUp(() => removePasskey(props.passkey.id))
            .then(() => true),
    );
    const [stale, setStale] = createSignal(false);
    // Cancelling the step-up leaves this one open with no error
    const error = () => {
        const cause = remove.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return accountErrorMessage(cause);
    };

    function open() {
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (remove.pending()) return;
        setStale(false);
        const result = await remove.run();
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog account-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>{`Remove ${passkeyLabel(props.passkey)}?`}</h2>
            <p>
                You won't be able to sign in with it again, and your other
                sessions will be signed out. Removing it asks for your security
                key, or your password if you have none.
            </p>
            <form onSubmit={onSubmit}>
                <p class={'confirm-dialog-error'} role={'alert'}>
                    {error()}
                </p>
                <div class={'confirm-dialog-actions'}>
                    <button
                        type={'button'}
                        onClick={() => toggleDialog(dialog, false)}
                    >
                        Cancel
                    </button>
                    <button
                        type={'submit'}
                        class={'danger'}
                        disabled={remove.pending()}
                    >
                        Remove
                    </button>
                </div>
            </form>
        </dialog>
    );
}
