import { describe, expect, it, vi } from 'vitest';
import { toggleDialog, type ModalDialog } from './dialog';

function fakeDialog(open: boolean) {
    const dialog = {
        open,
        showModal: vi.fn(() => {
            dialog.open = true;
        }),
        close: vi.fn(() => {
            dialog.open = false;
        }),
    } satisfies ModalDialog;
    return dialog;
}

describe('toggleDialog', () => {
    it('opens a closed dialog as a modal', () => {
        const dialog = fakeDialog(false);
        toggleDialog(dialog, true);
        expect(dialog.showModal).toHaveBeenCalledOnce();
    });

    it('closes an open dialog', () => {
        const dialog = fakeDialog(true);
        toggleDialog(dialog, false);
        expect(dialog.close).toHaveBeenCalledOnce();
    });

    it('leaves a dialog already in that state alone', () => {
        const open = fakeDialog(true);
        const closed = fakeDialog(false);
        toggleDialog(open, true);
        toggleDialog(closed, false);
        expect(open.showModal).not.toHaveBeenCalled();
        expect(closed.close).not.toHaveBeenCalled();
    });
});
