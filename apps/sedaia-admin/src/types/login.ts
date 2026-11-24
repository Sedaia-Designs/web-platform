/**
 * What the account must do after a correct password: change its temporary
 * password, register a first passkey, or sign in with an existing one.
 */
export type LoginNext = 'password-reset' | 'enroll-passkey' | 'check-passkey';

export interface LoginResponse {
    next: LoginNext;
}
