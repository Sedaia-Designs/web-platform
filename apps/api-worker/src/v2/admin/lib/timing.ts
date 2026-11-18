import { HASH_DELAY_MAX_MS, HASH_DELAY_MIN_MS } from '~/v2/admin/constants.ts';

/**
 * Waits for `ms` milliseconds without using CPU time.
 *
 * @param ms How long to wait, in milliseconds.
 * @return A promise that resolves once the time has passed.
 */
export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Waits for a random time between {@link HASH_DELAY_MIN_MS} and
 * {@link HASH_DELAY_MAX_MS}, roughly as long as a real `verifyPassword` call.
 *
 * Use it on the unknown-username path of the login route, so that reply takes
 * about as long as a wrong password for a real user. The jitter comes from
 * `crypto.getRandomValues`, so the delay can't be predicted.
 *
 * @return A promise that resolves once the delay has passed.
 */
export function sleepLikeHash(): Promise<void> {
    const [random] = crypto.getRandomValues(new Uint32Array(1));
    const fraction = random! / 0x1_0000_0000;
    return sleep(
        HASH_DELAY_MIN_MS + fraction * (HASH_DELAY_MAX_MS - HASH_DELAY_MIN_MS),
    );
}
