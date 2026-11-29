/** The parts of an HTMLDialogElement that {@link toggleDialog} uses. */
export interface ModalDialog {
    readonly open: boolean;
    showModal(): void;
    close(): void;
}

/** Opens `dialog` as a modal or closes it, doing nothing when it is already in that state. */
export function toggleDialog(dialog: ModalDialog, open: boolean): void {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
}
