import { createContext } from 'solid-js';

/** Wraps admin calls that a guard on the worker may refuse until the user steps up. */
export interface StepUpState {
    /**
     * Runs a minor destructive action. When the worker asks for a password confirmation, opens
     * the password dialog and retries once.
     *
     * @throws {StepUpCancelled} When the user cancels the dialog.
     */
    withConfirmation<T>(action: () => Promise<T>): Promise<T>;
    /**
     * Runs a root-level action. When the worker asks for elevation, opens the security key
     * dialog and retries once.
     *
     * @throws {StepUpCancelled} When the user cancels the dialog.
     */
    withElevation<T>(action: () => Promise<T>): Promise<T>;
    /**
     * Runs an action that a guard may refuse for either reason, and opens whichever dialog its
     * 403 names before retrying once.
     *
     * @throws {StepUpCancelled} When the user cancels the dialog.
     */
    withStepUp<T>(action: () => Promise<T>): Promise<T>;
}

/** Provided by `StepUp` inside the protected layout, so only signed-in pages have it. */
export const StepUpContext = createContext<StepUpState>();
