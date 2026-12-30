import { StepUpError } from '~/api/auth';
import { stepUpNeeded, type StepUpKind } from '~/api/step-up';

/**
 * Runs `action`, and when it fails because it needs a step-up, runs that step-up's prompt and
 * retries it once. A second failure passes through as it is, even one that needs a step-up again
 * (a password confirmation is single-use and consumed even when the action fails), so the user
 * is never asked twice for one call.
 *
 * @param action The admin call to make.
 * @param promptFor The prompt that fixes an error from `action`, or `null` when none does.
 *     A prompt rejects with `StepUpCancelled` when the user gives up.
 * @throws {StepUpCancelled} When the user cancels the prompt; the action isn't retried.
 */
export async function retryAfterPrompt<T>(
    action: () => Promise<T>,
    promptFor: (error: unknown) => (() => Promise<void>) | null,
): Promise<T> {
    let prompt: (() => Promise<void>) | null;
    try {
        return await action();
    } catch (error) {
        prompt = promptFor(error);
        if (prompt === null) throw error;
    }
    await prompt();
    return action();
}

/**
 * A `promptFor` for {@link retryAfterPrompt}: the prompt for the step-up a refused admin call
 * names (see `stepUpNeeded`), or `null` for any other failure.
 *
 * @param prompts Each step-up's prompt.
 * @param only Answer only this step-up, and `null` for the other.
 */
export function promptForStepUp(
    prompts: Record<StepUpKind, () => Promise<void>>,
    only?: StepUpKind,
): (error: unknown) => (() => Promise<void>) | null {
    return (error) => {
        const kind = stepUpNeeded(error);
        return kind !== null && (only === undefined || kind === only)
            ? prompts[kind]
            : null;
    };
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
