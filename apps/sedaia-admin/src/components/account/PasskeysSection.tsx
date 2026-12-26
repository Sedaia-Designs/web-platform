import { revalidate } from '@solidjs/router';
import type { AccountPasskey } from '@sedaia/types/api/v2/responses';
import type { AccountRole } from '@sedaia/types/database';
import {
    createMemo,
    createUniqueId,
    Errored,
    For,
    Loading,
    Show,
} from 'solid-js';
import {
    accountErrorMessage,
    listAccountPasskeys,
    listAccountSessions,
} from '~/api';
import {
    passkeyKind,
    passkeyLabel,
    passkeyWarnings,
    removalBlock,
} from '~/lib/account';
import { formatTime } from '~/lib/dates';
import AddPasskeyDialog from './AddPasskeyDialog';
import RemovePasskeyDialog from './RemovePasskeyDialog';
import RenamePasskeyDialog from './RenamePasskeyDialog';

/**
 * The account's passkeys, each with Rename and Remove, and **Add a passkey** above them. Remove
 * is disabled, with the reason beside it, where the API would refuse it. Warns above the list
 * when the account has a single passkey, or a sudoer or root has no security key.
 */
export default function PasskeysSection(props: { role: AccountRole }) {
    let openAdd!: () => void;
    const passkeys = createMemo(() => listAccountPasskeys());
    const refresh = () => revalidate(listAccountPasskeys.key);

    return (
        <section class={'account-panel'} aria-labelledby={'account-passkeys'}>
            <div class={'account-panel-header'}>
                <h2 id={'account-passkeys'}>Passkeys</h2>
                <button type={'button'} onClick={() => openAdd()}>
                    Add a passkey
                </button>
            </div>
            <p class={'field-note'}>
                You sign in with your password and a passkey.
                <Show when={props.role !== 'user'}>
                    {' '}
                    Your role's step-up needs a security key: a passkey that
                    stays on one device, such as a YubiKey.
                </Show>
            </p>
            <Errored
                fallback={(error) => (
                    <p class={'form-error'} role={'alert'}>
                        {accountErrorMessage(error())}
                    </p>
                )}
            >
                <Loading
                    fallback={<p class={'field-note'}>Loading passkeys…</p>}
                >
                    <For each={passkeyWarnings(passkeys(), props.role)}>
                        {(warning) => (
                            <p class={'account-warning'} role={'status'}>
                                {warning}
                            </p>
                        )}
                    </For>
                    <ul class={'account-list'}>
                        <For each={passkeys()}>
                            {(passkey) => (
                                <PasskeyRow
                                    passkey={passkey}
                                    block={removalBlock(
                                        passkeys(),
                                        passkey,
                                        props.role,
                                    )}
                                    onChange={refresh}
                                />
                            )}
                        </For>
                    </ul>
                </Loading>
            </Errored>
            <AddPasskeyDialog
                bindOpen={(open) => (openAdd = open)}
                onDone={refresh}
            />
        </section>
    );
}

function PasskeyRow(props: {
    passkey: AccountPasskey;
    /** Why it can't be removed, or `undefined` when it can. */
    block: string | undefined;
    onChange: () => void;
}) {
    let openRename!: () => void;
    let openRemove!: () => void;
    const noteId = `passkey-note-${createUniqueId()}`;

    return (
        <li class={'account-row'}>
            <div class={'account-row-main'}>
                <span class={'account-row-title'}>
                    {passkeyLabel(props.passkey)}
                </span>
                <span
                    class={'account-badge'}
                    data-kind={props.passkey.deviceBound ? 'device' : 'synced'}
                >
                    {passkeyKind(props.passkey)}
                </span>
            </div>
            <p class={'account-row-meta'}>
                Added {formatTime(props.passkey.createdAt)} · Last used{' '}
                {props.passkey.lastUsedAt === null
                    ? 'never'
                    : formatTime(props.passkey.lastUsedAt)}
            </p>
            <Show when={props.block}>
                {(reason) => (
                    <p class={'account-row-note'} id={noteId}>
                        {reason()}
                    </p>
                )}
            </Show>
            <div class={'account-row-actions'}>
                <button
                    type={'button'}
                    aria-label={`Rename ${passkeyLabel(props.passkey)}`}
                    onClick={() => openRename()}
                >
                    Rename
                </button>
                <button
                    type={'button'}
                    class={'danger'}
                    aria-label={`Remove ${passkeyLabel(props.passkey)}`}
                    aria-describedby={props.block ? noteId : undefined}
                    disabled={props.block !== undefined}
                    onClick={() => openRemove()}
                >
                    Remove
                </button>
            </div>
            <RenamePasskeyDialog
                passkey={props.passkey}
                bindOpen={(open) => (openRename = open)}
                onDone={props.onChange}
            />
            <RemovePasskeyDialog
                passkey={props.passkey}
                bindOpen={(open) => (openRemove = open)}
                onDone={() => {
                    props.onChange();
                    // The removal signed out the other sessions
                    revalidate(listAccountSessions.key);
                }}
            />
        </li>
    );
}
