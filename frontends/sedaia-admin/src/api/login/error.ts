/** A failed sign-in step, with a message fit to show on the login form. */
export class LoginError extends Error {
    readonly status: number;

    constructor(message: string, status: number) {
        super(message);
        this.name = 'LoginError';
        this.status = status;
    }
}
