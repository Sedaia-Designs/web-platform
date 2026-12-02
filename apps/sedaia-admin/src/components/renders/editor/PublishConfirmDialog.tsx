import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import type { PublishAction } from '~/lib/renders';

const verbs: Record<PublishAction, string> = {
    publish: 'Publish',
    schedule: 'Schedule',
    reschedule: 'Reschedule',
    unschedule: 'Unschedule',
};

/**
 * The editor's publish confirmation, for the saved render: publishing it today or on the scheduled
 * date, or for a scheduled render, moving it to another date or unscheduling it.
 */
export default function PublishConfirmDialog(props: {
    render: RenderResponse;
    /** Receives the dialog element, which the editor opens and closes. */
    dialogRef: (el: HTMLDialogElement) => void;
    action: PublishAction;
    /** The date it goes public on, for a scheduled publish or reschedule. */
    publishDate: string;
    pending: boolean;
    error: string | undefined;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    // Publishing waits until the form is saved, so the saved flag is the one ticked in the form
    function explanation(): string {
        const hidden = props.render.hidden;
        switch (props.action) {
            case 'publish':
                return hidden
                    ? "Its files go to the CDN today, but it stays out of the gallery while Hidden is ticked. Once published, its date and image can't be changed here."
                    : "It goes public today. Once published, its date and image can't be changed here.";
            case 'schedule':
                return hidden
                    ? `It publishes on ${props.publishDate}, but stays out of the gallery while Hidden is ticked. Its files move to the CDN now, and its schedule can change until then.`
                    : `It goes public on ${props.publishDate}. Its files move to the CDN now, and its schedule can change until then.`;
            case 'reschedule':
                return hidden
                    ? `It publishes on ${props.publishDate} instead of ${props.render.publishDate}, but stays out of the gallery while Hidden is ticked.`
                    : `It goes public on ${props.publishDate} instead of ${props.render.publishDate}.`;
            case 'unschedule':
                return 'It goes back to unpublished, and its files move back to staging. It can be edited and published again later.';
        }
    }

    return (
        <dialog
            ref={props.dialogRef}
            class={'session-dialog step-up-dialog'}
            aria-labelledby={'publish-render-title'}
        >
            <h2 id={'publish-render-title'}>
                {verbs[props.action]} {props.render.displayName}?
            </h2>
            <p>{explanation()}</p>
            <p class={'step-up-error'} role={'alert'}>
                {props.error}
            </p>
            <div class={'step-up-actions'}>
                <button type={'button'} onClick={() => props.onCancel()}>
                    Cancel
                </button>
                <button
                    type={'button'}
                    disabled={props.pending}
                    onClick={() => props.onConfirm()}
                >
                    {verbs[props.action]}
                </button>
            </div>
        </dialog>
    );
}
