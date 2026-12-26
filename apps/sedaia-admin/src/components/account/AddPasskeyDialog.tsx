import { createRequest } from '@sedaia/api/solid';
import { createSignal, createUniqueId, untrack, useContext } from 'solid-js';
import {
    accountErrorMessage,
    postPasskeyOptions,
    registerPasskey,
} from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

/** Longest passkey name, matching `PASSKEY_NICKNAME_MAX_LENGTH` in the API. */
const NICKNAME_MAX_LENGTH = 64;

/**
 * Registers a new passkey: an optional name, the step-up the API asks for before it hands out
 * the registration options (the security key, or the password for an account without one),
 * then the browser's passkey prompt.
 */
export default function AddPasskeyDialog(props: {
    /** Receives the function that opens the dialog, once, for the section's button. */
    bindOpen: (open: () => void) => void;
    /** Called once the passkey is saved, so the list revalidates. */
    onDone: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('AddPasskeyDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `passkey-add-title-${createUniqueId()}`;
    const [nickname, setNickname] = createSignal('');
    const [stale, setStale] = createSignal(false);
    const add = createRequest(async (name: string | null) => {
        const options = await stepUp.withStepUp(() => postPasskeyOptions());
        return registerPasskey(options, name);
    });
    // Cancelling the step-up leaves this one as it was, with no error
    const error = () => {
        const cause = add.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return accountErrorMessage(cause);
    };

    function open() {
        setNickname('');
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (add.pending()) return;
        setStale(false);
        const result = await add.run(nickname().trim() || null);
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
            <h2 id={titleId}>Add a passkey</h2>
            <p>
                You'll be asked to confirm with your security key, or your
                password if you have none. Then your browser will ask you to
                create the passkey.
            </p>
            <form onSubmit={onSubmit}>
                <label for={`${titleId}-name`}>Name (optional)</label>
                <input
                    id={`${titleId}-name`}
                    type={'text'}
                    value={nickname()}
                    maxlength={NICKNAME_MAX_LENGTH}
                    placeholder={'Such as "YubiKey" or "Work laptop"'}
                    autocomplete={'off'}
                    disabled={add.pending()}
                    onInput={(e) => setNickname(e.currentTarget.value)}
                />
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
                    <button type={'submit'} disabled={add.pending()}>
                        Continue
                    </button>
                </div>
            </form>
        </dialog>
    );
}
