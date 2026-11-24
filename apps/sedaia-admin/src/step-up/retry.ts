import { StepUpError } from '~/api/auth';

/**
 * Runs `action`, and when it fails because it needs a step-up, runs `prompt` and retries it once.
 * A second failure passes through as it is, even one that needs the step-up again (a password
 * confirmation is single-use and consumed even when the action fails), so the user is never
 * asked twice for one call.
 *
 * @param action The admin call to make.
 * @param needsPrompt Whether an error from `action` means the step-up is missing.
 * @param prompt Runs the step-up; rejects with `StepUpCancelled` when the user gives up.
 * @throws {StepUpCancelled} When the user cancels the prompt; the action isn't retried.
 */
export async function retryAfterPrompt<T>(
    action: () => Promise<T>,
    needsPrompt: (error: unknown) => boolean,
    prompt: () => Promise<void>,
): Promise<T> {
    try {
        return await action();
    } catch (error) {
        if (!needsPrompt(error)) throw error;
    }
    await prompt();
    return action();
}

/**
 * Makes one step-up attempt for a dialog and answers what to show: `undefined` on success, or the
 * message for the user when the attempt failed. The dialog stays open on a failure, so the user
 * can try again.
 */
export async function attemptStepUp(
    attempt: () => Promise<void>,
): Promise<string | undefined> {
    try {
        await attempt();
        return undefined;
    } catch (error) {
        return error instanceof StepUpError
            ? error.message
            : 'Something went wrong. Try again.';
    }
}
