import { createRequest } from '@sedaia/api/solid';
import { createSignal, createUniqueId, untrack, useContext } from 'solid-js';
import { releaseErrorMessage, revokeKey } from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';
import type { ApiKeySummary } from '~/types';

/** Asks before revoking a key, then revokes it behind a passkey step-up. */
export default function RevokeKeyDialog(props: {
    slug: string;
    apiKey: ApiKeySummary;
    /** Receives the function that opens the dialog, once, for the row's Revoke button. */
    bindOpen: (open: () => void) => void;
    /** Called once the key is revoked, so the list revalidates. */
    onDone: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('RevokeKeyDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `key-revoke-title-${createUniqueId()}`;
    const revoke = createRequest(() =>
        stepUp.withElevation(() => revokeKey(props.slug, props.apiKey.id)),
    );
    const [stale, setStale] = createSignal(false);
    // Cancelling the step-up leaves this dialog open with no error
    const error = () => {
        const cause = revoke.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return releaseErrorMessage(cause);
    };

    function open() {
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (revoke.pending()) return;
        setStale(false);
        const result = await revoke.run();
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog revoke-key-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>{`Revoke ${props.apiKey.name}?`}</h2>
            <p>CI using it stops working at once.</p>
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
                        disabled={revoke.pending()}
                    >
                        Revoke
                    </button>
                </div>
            </form>
        </dialog>
    );
}
