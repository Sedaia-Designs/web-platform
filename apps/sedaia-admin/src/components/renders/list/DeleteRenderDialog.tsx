import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createRequest } from '@sedaia/api/solid';
import {
    createSignal,
    createUniqueId,
    Show,
    useContext,
    untrack,
} from 'solid-js';
import { deleteRender, renderErrorMessage } from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

/**
 * Deletes a render from the list. It asks for the render's slug here, then the API asks for a
 * password confirmation, which the step-up dialog collects before the delete is retried.
 */
export default function DeleteRenderDialog(props: {
    render: RenderResponse;
    /** Receives the function that opens the dialog, once, for the row's menu. */
    bindOpen: (open: () => void) => void;
    /** Called once the render is deleted, so the row revalidates. */
    onDone: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('DeleteRenderDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `render-delete-title-${createUniqueId()}`;
    // A render that's already scheduled is removed at once, so the dialog says so
    const scheduledForDeletion = () => props.render.deleteAfter !== null;
    const unpublished = () => props.render.publishDate == null;
    const [typedSlug, setTypedSlug] = createSignal('');
    const slugMatches = () => typedSlug().trim() === props.render.slug;

    const remove = createRequest((id: string, slug: string) =>
        stepUp.withConfirmation(() => deleteRender(id, slug)).then(() => true),
    );
    // Whether the last run's error is from before the dialog was last opened
    const [stale, setStale] = createSignal(false);
    // Cancelling the password dialog leaves this one open with no error, to try again or cancel
    const error = () => {
        const cause = remove.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return renderErrorMessage(cause);
    };

    function open() {
        setTypedSlug('');
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        const slug = typedSlug().trim();
        if (slug !== props.render.slug || remove.pending()) return;

        setStale(false);
        const result = await remove.run(props.render.id, slug);
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'session-dialog step-up-dialog delete-render-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>
                Delete {props.render.displayName}
                {scheduledForDeletion() ? ' now' : ''}?
            </h2>
            <Show
                when={scheduledForDeletion()}
                fallback={
                    <p>
                        This takes the render off the site at once. Its files
                        and entry are removed for good after{' '}
                        {unpublished() ? 'a day' : '7 days'}; until then you can
                        restore it from its options. Type{' '}
                        <code>{props.render.slug}</code> to confirm.
                    </p>
                }
            >
                <p>
                    This skips the wait and removes the render's files and entry
                    for good right away; it can't be restored afterwards. Type{' '}
                    <code>{props.render.slug}</code> to confirm.
                </p>
            </Show>
            <form onSubmit={onSubmit}>
                <input
                    type={'text'}
                    name={'slug'}
                    value={typedSlug()}
                    onInput={(e) => setTypedSlug(e.currentTarget.value)}
                    aria-label={'Render slug'}
                    autocomplete={'off'}
                    autocapitalize={'off'}
                    spellcheck={'false'}
                    required
                    disabled={remove.pending()}
                />
                <p class={'step-up-error'} role={'alert'}>
                    {error()}
                </p>
                <div class={'step-up-actions'}>
                    <button
                        type={'button'}
                        onClick={() => toggleDialog(dialog, false)}
                    >
                        Cancel
                    </button>
                    <button
                        type={'submit'}
                        class={'danger'}
                        disabled={!slugMatches() || remove.pending()}
                    >
                        {scheduledForDeletion() ? 'Delete now' : 'Delete'}
                    </button>
                </div>
            </form>
        </dialog>
    );
}
