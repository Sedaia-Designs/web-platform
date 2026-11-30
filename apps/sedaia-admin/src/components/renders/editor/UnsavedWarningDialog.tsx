import { RenderResponse } from '@sedaia/types/api/v2/responses';

export default function UnsavedWarningDialog(props: {
    render: RenderResponse;
    dialogRef: (el: HTMLDialogElement) => void;
    error: string | undefined;
    onSave: () => void;
    onCancel: () => void;
    onDiscard: () => void;
    bypass: boolean;
}) {
    return (
        <dialog
            ref={props.dialogRef}
            class={'session-dialog step-up-dialog'}
            aria-labelledby={'unsaved-changes-confirmation'}
        >
            <h2>Unsaved Changes</h2>
            <p>Are you sure you want to leave? You have unsaved Changes</p>
            <div class={'step-up-actions'}>
                <button type={'button'} onClick={() => props.onSave()}>
                    Save
                </button>
                <button type={'button'} onClick={() => props.onDiscard()}>
                    Discard
                </button>
                <button type={'button'} onClick={() => props.onCancel()}>
                    Cancel
                </button>
            </div>
        </dialog>
    );
}
