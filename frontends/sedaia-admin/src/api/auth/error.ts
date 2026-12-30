/** A failed step-up attempt (password confirmation or elevation), with a message fit to show in its dialog. */
export class StepUpError extends Error {
    readonly status: number;

    /**
     * @param message The message for the user.
     * @param status The response status, or 0 when the request never reached the API.
     */
    constructor(message: string, status: number) {
        super(message);
        this.name = 'StepUpError';
        this.status = status;
    }
}
