import { StepUpCancelled } from './cancelled';

/** One step-up dialog's open request, shared by every action waiting on it. */
export interface PromptGate {
    /**
     * Opens the dialog, or joins the request already open. Resolves once the user completes the
     * step-up.
     *
     * @throws {StepUpCancelled} When the user cancels instead.
     */
    request(): Promise<void>;
    /** The user completed the step-up: closes the dialog and resolves every waiting request. */
    succeed(): void;
    /** The user gave up: closes the dialog and rejects every waiting request. */
    cancel(): void;
    /** Whether a request is waiting on the dialog. */
    readonly pending: boolean;
}

/**
 * Connects a step-up dialog to the actions waiting on it. `succeed` and `cancel` do nothing when
 * no request is open, so a dialog's own `close` event can call `cancel` safely after a success.
 *
 * @param open Shows the dialog.
 * @param close Hides the dialog.
 */
export function createPromptGate(
    open: () => void,
    close: () => void,
): PromptGate {
    let waiting:
        { promise: Promise<void>; settle(ok: boolean): void } | undefined;

    function finish(ok: boolean): void {
        const current = waiting;
        if (current === undefined) return;
        // Clear first: closing the dialog fires its close event, which calls cancel() again
        waiting = undefined;
        close();
        current.settle(ok);
    }

    return {
        request() {
            if (waiting === undefined) {
                let settle!: (ok: boolean) => void;
                const promise = new Promise<void>((resolve, reject) => {
                    settle = (ok) =>
                        ok ? resolve() : reject(new StepUpCancelled());
                });
                waiting = { promise, settle };
                open();
            }
            return waiting.promise;
        },
        succeed: () => finish(true),
        cancel: () => finish(false),
        get pending() {
            return waiting !== undefined;
        },
    };
}
