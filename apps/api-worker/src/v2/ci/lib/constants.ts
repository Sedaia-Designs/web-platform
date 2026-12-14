/**
 * @file CI API key settings: the token format and the rate limit window.
 */

/** Fixed start of every token, so secret scanners and log filters can find a leaked one. */
export const API_KEY_PREFIX = 'sedaia_ci_';

/** Length of the lookup part: 12 base32 characters, 60 bits. */
export const API_KEY_LOOKUP_LENGTH = 12;

/** Random bytes in the secret part. */
export const API_KEY_SECRET_BYTES = 32;

/** Base64url length of {@link API_KEY_SECRET_BYTES} bytes, without padding. */
export const API_KEY_SECRET_LENGTH = Math.ceil((API_KEY_SECRET_BYTES * 4) / 3);

/**
 * Matches the `period` of `CI_KEY_RATE_LIMIT` and `CI_KEY_FAIL_RATE_LIMIT` in
 * wrangler.jsonc; sent as `Retry-After` on a 429.
 */
export const CI_RATE_LIMIT_PERIOD_SECONDS = 60;

/** Shortest gap between two `last_used_at` writes for one key. */
export const LAST_USED_INTERVAL = '1 minute';

/** Days a new key lives when the request names none. */
export const API_KEY_DEFAULT_EXPIRY_DAYS = 90;

/** Most days a key may be created for. */
export const API_KEY_MAX_EXPIRY_DAYS = 365;

/** A key that expires within this many days is shown as `expiring`. */
export const API_KEY_EXPIRING_DAYS = 14;

/** The repository Actions secret that holds the token. */
export const CI_SECRET_NAME = 'SEDAIA_CI_KEY';

/** The repository Actions variable that holds the API origin. */
export const CI_API_URL_VARIABLE = 'SEDAIA_API_URL';

/** The repository Actions variable that holds the project slug. */
export const CI_PROJECT_VARIABLE = 'SEDAIA_PROJECT';
