/** The editor's warning when leaving with unsaved changes: save them, discard them, or stay. */
export default function UnsavedWarningDialog(props: {
    /** Receives the dialog element, which the editor opens and closes. */
    dialogRef: (el: HTMLDialogElement) => void;
    /** Whether a save is running, which holds the buttons still. */
    pending: boolean;
    /** Whether the form can be saved; a new render can't until it has an image. */
    canSave: boolean;
    /** Why the save failed, if it did. */
    error: string | undefined;
    onSave: () => void;
    onCancel: () => void;
    onDiscard: () => void;
}) {
    return (
        <dialog
            ref={props.dialogRef}
            class={'confirm-dialog'}
            aria-labelledby={'unsaved-changes-confirmation'}
        >
            <h2 id={'unsaved-changes-confirmation'}>Unsaved Changes</h2>
            <p>Are you sure you want to leave? You have unsaved changes.</p>
            <p class={'confirm-dialog-error'} role={'alert'}>
                {props.error}
            </p>
            <div class={'confirm-dialog-actions'}>
                <button
                    type={'button'}
                    disabled={props.pending || !props.canSave}
                    onClick={() => props.onSave()}
                >
                    Save
                </button>
                <button
                    type={'button'}
                    disabled={props.pending}
                    onClick={() => props.onDiscard()}
                >
                    Discard
                </button>
                <button type={'button'} onClick={() => props.onCancel()}>
                    Cancel
                </button>
            </div>
        </dialog>
    );
}
