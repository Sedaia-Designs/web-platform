import type { AccountPasskey } from '@sedaia/types/api/v2/responses';
import type { AccountRole } from '@sedaia/types/database';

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
 * `DELETE /account/passkeys/{id}`, so the panel can explain before asking for a password: the
 * last passkey always stays, and a sudoer or root keeps one security key for the step-up.
 *
 * @param passkeys Every passkey of the account, `passkey` included.
 * @param passkey The passkey to remove.
 * @param role The account's role.
 */
export function removalBlock(
    passkeys: readonly AccountPasskey[],
    passkey: AccountPasskey,
    role: AccountRole,
): string | undefined {
    const rest = passkeys.filter((other) => other.id !== passkey.id);
    if (rest.length === 0) {
        return 'This is your only passkey. Add another before removing it.';
    }
    if (
        role !== 'user' &&
        passkey.deviceBound &&
        rest.every((other) => !other.deviceBound)
    ) {
        return 'Your role needs a security key for its step-up. Add another one before removing this one.';
    }
    return undefined;
}

/**
 * The warnings to show above an account's passkeys, most serious first, or none.
 *
 * - A sudoer or root with no security key can't step up, so it can't do anything that
 *   needs the step-up, and its passkeys change behind only a password.
 * - An account with a single passkey loses access when it loses that key: there is no
 *   recovery but an edit to the database.
 *
 * @param passkeys Every passkey of the account.
 * @param role The account's role.
 */
export function passkeyWarnings(
    passkeys: readonly AccountPasskey[],
    role: AccountRole,
): string[] {
    const warnings: string[] = [];
    if (role !== 'user' && !passkeys.some((passkey) => passkey.deviceBound)) {
        warnings.push(
            "You have no security key, so you can't use the step-up your role needs. Add one, such as a YubiKey.",
        );
    }
    if (passkeys.length === 1) {
        warnings.push(
            role === 'user'
                ? "You have only one passkey. Add a backup, so losing it doesn't lock you out."
                : "You have only one passkey. Add a second security key as a backup, so losing it doesn't lock you out.",
        );
    }
    return warnings;
}
