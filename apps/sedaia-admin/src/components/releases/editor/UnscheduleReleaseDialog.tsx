/**
 * The release editor's confirmation for unscheduling a scheduled release: its files go back to
 * staging and it becomes a draft again, without its labels.
 */
export default function UnscheduleReleaseDialog(props: {
    displayVersion: string;
    publishDate: string;
    /** Receives the dialog element, which the editor opens and closes. */
    dialogRef: (el: HTMLDialogElement) => void;
    pending: boolean;
    error: string | undefined;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    return (
        <dialog
            ref={props.dialogRef}
            class={'confirm-dialog'}
            aria-labelledby={'unschedule-release-title'}
        >
            <h2 id={'unschedule-release-title'}>
                Unschedule {props.displayVersion}?
            </h2>
            <p>
                It won't go public on {props.publishDate}. It goes back to a
                draft: its files move back to staging and its status labels come
                off. It can be edited and published again later.
            </p>
            <p class={'confirm-dialog-error'} role={'alert'}>
                {props.error}
            </p>
            <div class={'confirm-dialog-actions'}>
                <button type={'button'} onClick={() => props.onCancel()}>
                    Cancel
                </button>
                <button
                    type={'button'}
                    disabled={props.pending}
                    onClick={() => props.onConfirm()}
                >
                    Unschedule
                </button>
            </div>
        </dialog>
    );
}
