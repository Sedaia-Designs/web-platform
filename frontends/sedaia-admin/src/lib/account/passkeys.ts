import type { AccountPasskey } from '@sedaia/types/api/v2/responses';

/** What kind of passkey it is: a device-bound security key, or one synced between devices. */
export function passkeyKind(passkey: AccountPasskey): string {
    return passkey.deviceBound ? 'Security key' : 'Synced passkey';
}

/** The name to show for a passkey: its nickname, or its kind when it has none. */
export function passkeyLabel(passkey: AccountPasskey): string {
    return passkey.nickname ?? passkeyKind(passkey);
}

/**
 * Why `passkey` can't be removed, or `undefined` when it can. Mirrors the API's checks on
 * `DELETE /account/passkeys/{id}`, so the panel can explain before asking for the step-up: the
 * last passkey always stays.
 *
 * @param passkeys Every passkey of the account, `passkey` included.
 * @param passkey The passkey to remove.
 */
export function removalBlock(
    passkeys: readonly AccountPasskey[],
    passkey: AccountPasskey,
): string | undefined {
    const rest = passkeys.filter((other) => other.id !== passkey.id);
    if (rest.length === 0) {
        return 'This is your only passkey. Add another before removing it.';
    }
    return undefined;
}

/**
 * The warnings to show above an account's passkeys, or none. An account with a single passkey
 * loses access when it loses that key: there is no recovery but an edit to the database.
 *
 * @param passkeys Every passkey of the account.
 */
export function passkeyWarnings(passkeys: readonly AccountPasskey[]): string[] {
    return passkeys.length === 1
        ? [
              "You have only one passkey. Add a backup, so losing it doesn't lock you out.",
          ]
        : [];
}
