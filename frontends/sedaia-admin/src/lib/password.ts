/**
 * Length hints for choosing a new password, matching `PASSWORD_MIN_LENGTH` and
 * `PASSWORD_MAX_LENGTH` in the API (services/api-worker/src/v2/admin/constants.ts). They only
 * drive the form's `minlength` / `maxlength`; the API makes the final check, so a drift just
 * means it rejects the password with its own message.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
