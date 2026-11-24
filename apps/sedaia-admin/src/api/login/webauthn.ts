/**
 * Turns an error from the browser's passkey prompt into a message for the user.
 *
 * @param error What `startAuthentication` or `startRegistration` threw.
 * @param fallback The message for any other error.
 */
export function webAuthnErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof Error) {
        switch (error.name) {
            case 'NotAllowedError':
            case 'AbortError':
                return 'The passkey prompt was cancelled or timed out.';
            case 'InvalidStateError':
                // Registration only: the authenticator already holds a passkey for this account
                return 'This passkey is already registered.';
            case 'SecurityError':
                return 'This site is not allowed to use passkeys here.';
            case 'NotSupportedError':
                return 'This browser does not support passkeys.';
        }
    }
    return fallback;
}
