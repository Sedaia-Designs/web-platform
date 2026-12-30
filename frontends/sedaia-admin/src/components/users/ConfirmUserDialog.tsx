import { createRequest } from '@sedaia/api/solid';
import { createSignal, createUniqueId, untrack, useContext } from 'solid-js';
import { usersErrorMessage } from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

/** Asks before an action on an account, then runs it behind a passkey step-up. */
export default function ConfirmUserDialog(props: {
    title: string;
    message: string;
    confirmLabel: string;
    action: () => Promise<void>;
    /** Receives the function that opens the dialog, once, for the row's button. */
    bindOpen: (open: () => void) => void;
    /** Called once the action succeeds, so the list revalidates. */
    onDone: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('ConfirmUserDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `user-confirm-title-${createUniqueId()}`;
    const request = createRequest(() =>
        stepUp.withElevation(() => props.action()).then(() => true),
    );
    const [stale, setStale] = createSignal(false);
    // Cancelling the step-up leaves this dialog open with no error
    const error = () => {
        const cause = request.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return usersErrorMessage(cause);
    };

    function open() {
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (request.pending()) return;
        setStale(false);
        if (!(await request.run())) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>{props.title}</h2>
            <p>{props.message}</p>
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
                        disabled={request.pending()}
                    >
                        {props.confirmLabel}
                    </button>
                </div>
            </form>
        </dialog>
    );
}
