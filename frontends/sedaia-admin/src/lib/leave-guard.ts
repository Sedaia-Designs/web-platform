import { useBeforeLeave, type BeforeLeaveEventArgs } from '@solidjs/router';
import { createEffect } from 'solid-js';
import { toggleDialog } from './dialog';

/** What {@link createLeaveGuard} gives a page with a form. */
export interface LeaveGuard {
    /** Receives the unsaved changes dialog, which the guard opens. */
    dialogRef: (el: HTMLDialogElement) => void;
    /** Closes the dialog, staying on the page. */
    stay: () => void;
    /** Closes the dialog and goes where the held-back navigation was going. */
    leave: () => void;
    /** Navigates right after a save, past the guard, which would still see the changes. */
    leaveSaved: (go: () => void) => void;
}

/**
 * Holds back leaving a page with unsaved changes: in the app with the page's unsaved changes
 * dialog (Save, Discard, Cancel), and when the tab closes or reloads with the browser's own
 * prompt, listened for only while there's something to lose. Call it in the page's component.
 *
 * @param unsaved Whether leaving now would lose changes.
 */
export function createLeaveGuard(unsaved: () => boolean): LeaveGuard {
    let dialog: HTMLDialogElement | undefined;
    // The navigation the dialog is holding back
    let blocked: BeforeLeaveEventArgs | undefined;
    // Set while leaving right after a save, before its refetch clears the changes
    let leavingSaved = false;

    useBeforeLeave((e) => {
        if (leavingSaved || e.defaultPrevented || !unsaved()) return;
        e.preventDefault();
        blocked = e;
        if (dialog) toggleDialog(dialog, true);
    });

    createEffect(
        () => unsaved(),
        (changed) => {
            if (!changed) return;
            const warn = (e: BeforeUnloadEvent) => {
                e.preventDefault();
            };
            window.addEventListener('beforeunload', warn);
            return () => window.removeEventListener('beforeunload', warn);
        },
    );

    function stay() {
        blocked = undefined;
        if (dialog) toggleDialog(dialog, false);
    }

    return {
        dialogRef: (el) => (dialog = el),
        stay,
        leave() {
            const held = blocked;
            stay();
            held?.retry(true);
        },
        leaveSaved(go) {
            leavingSaved = true;
            try {
                go();
            } finally {
                leavingSaved = false;
            }
        },
    };
}
