import type { RenderResponse } from '@sedaia/types/api/v2/responses';

/** The editor's publish confirmation, for the saved render, today or on the scheduled date. */
export default function PublishConfirmDialog(props: {
    render: RenderResponse;
    /** Receives the dialog element, which the editor opens and closes. */
    dialogRef: (el: HTMLDialogElement) => void;
    scheduled: boolean;
    publishDate: string;
    pending: boolean;
    error: string | undefined;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    return (
        <dialog
            ref={props.dialogRef}
            class={'session-dialog step-up-dialog'}
            aria-labelledby={'publish-render-title'}
        >
            <h2 id={'publish-render-title'}>
                {props.scheduled ? 'Schedule' : 'Publish'}{' '}
                {props.render.displayName}?
            </h2>
            <p>
                {props.scheduled
                    ? `It goes public on ${props.publishDate}. Its files move to the CDN now.`
                    : 'It goes public today.'}{' '}
                This publishes the saved render: save any changes in the form
                first. Once published, its date and image can't be changed here.
            </p>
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
                    {props.scheduled ? 'Schedule' : 'Publish'}
                </button>
            </div>
        </dialog>
    );
}
