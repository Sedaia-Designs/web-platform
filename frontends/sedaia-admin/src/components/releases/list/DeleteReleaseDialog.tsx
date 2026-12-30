import { createRequest } from '@sedaia/api/solid';
import {
    createSignal,
    createUniqueId,
    Show,
    untrack,
    useContext,
} from 'solid-js';
import { deleteRelease, releaseErrorMessage } from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';
import type { ReleaseSummary } from '~/types';

/**
 * Deletes a release from the list. The first delete schedules it, a day out for a draft and a
 * week once published. Deleting one already scheduled removes it now: that asks for its version
 * typed here, then the API asks for a password confirmation, which the step-up dialog collects
 * before the delete is retried.
 */
export default function DeleteReleaseDialog(props: {
    release: ReleaseSummary;
    /** Receives the function that opens the dialog, once, for the row's menu. */
    bindOpen: (open: () => void) => void;
    /** Called once the release is deleted, so the list revalidates. */
    onDone: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('DeleteReleaseDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `release-delete-title-${createUniqueId()}`;
    const deleteNow = () => props.release.state === 'deleting';
    const [typed, setTyped] = createSignal('');
    const typedMatches = () => typed().trim() === props.release.displayVersion;

    const remove = createRequest((confirmVersion: string | undefined) => {
        const send = () =>
            deleteRelease(props.release.id, {
                updatedAt: props.release.updatedAt,
                confirmVersion,
            });
        return (
            confirmVersion === undefined
                ? send()
                : stepUp.withConfirmation(send)
        ).then(() => true);
    });
    // Whether the last run's error is from before the dialog was last opened
    const [stale, setStale] = createSignal(false);
    // Cancelling the password dialog leaves this one open with no error, to try again or cancel
    const error = () => {
        const cause = remove.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return releaseErrorMessage(cause);
    };

    function open() {
        setTyped('');
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (remove.pending() || (deleteNow() && !typedMatches())) return;

        setStale(false);
        const result = await remove.run(
            deleteNow() ? typed().trim() : undefined,
        );
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog delete-release-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>
                Delete {props.release.displayVersion}
                {deleteNow() ? ' now' : ''}?
            </h2>
            <Show
                when={deleteNow()}
                fallback={
                    <p>
                        This takes the release out of the public catalog at
                        once. Its files and entry are removed for good after{' '}
                        {props.release.state === 'draft' ? 'a day' : '7 days'};
                        until then you can restore it from its options.
                    </p>
                }
            >
                <p>
                    This skips the wait and removes the release's files and
                    entry for good right away; it can't be restored afterwards.
                    Type <code>{props.release.displayVersion}</code> to confirm.
                </p>
            </Show>
            <form onSubmit={onSubmit}>
                <Show when={deleteNow()}>
                    <input
                        type={'text'}
                        name={'confirmVersion'}
                        value={typed()}
                        onInput={(e) => setTyped(e.currentTarget.value)}
                        aria-label={'Release version'}
                        autocomplete={'off'}
                        autocapitalize={'off'}
                        spellcheck={'false'}
                        required
                        disabled={remove.pending()}
                    />
                </Show>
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
                        disabled={
                            (deleteNow() && !typedMatches()) || remove.pending()
                        }
                    >
                        {deleteNow() ? 'Delete now' : 'Delete'}
                    </button>
                </div>
            </form>
        </dialog>
    );
}
