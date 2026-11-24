/** The user closed a step-up dialog instead of completing it, so the wrapped action was given up. */
export class StepUpCancelled extends Error {
    constructor() {
        super('The step-up was cancelled.');
        this.name = 'StepUpCancelled';
    }
}

/** Whether a wrapped action failed because the user cancelled its step-up dialog. */
export function isStepUpCancelled(error: unknown): error is StepUpCancelled {
    return error instanceof StepUpCancelled;
}
