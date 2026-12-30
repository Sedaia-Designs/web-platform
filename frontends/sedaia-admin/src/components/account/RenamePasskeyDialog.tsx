import { createRequest } from '@sedaia/api/solid';
import type { AccountPasskey } from '@sedaia/types/api/v2/responses';
import { createSignal, createUniqueId, untrack } from 'solid-js';
import { accountErrorMessage, renamePasskey } from '~/api';
import { passkeyLabel } from '~/lib/account';
import { toggleDialog } from '~/lib/dialog';
import { requestError } from '~/lib/request';

/** Longest passkey name, matching `PASSKEY_NICKNAME_MAX_LENGTH` in the API. */
const NICKNAME_MAX_LENGTH = 64;

/** Renames a passkey. Saving an empty name clears it, so the passkey shows its kind instead. */
export default function RenamePasskeyDialog(props: {
    passkey: AccountPasskey;
    /** Receives the function that opens the dialog, once, for the row's Rename button. */
    bindOpen: (open: () => void) => void;
    /** Called once the passkey is renamed, so the list revalidates. */
    onDone: () => void;
}) {
    let dialog!: HTMLDialogElement;
    const titleId = `passkey-rename-title-${createUniqueId()}`;
    const [nickname, setNickname] = createSignal('');
    const rename = createRequest((name: string | null) =>
        renamePasskey(props.passkey.id, name),
    );
    const error = requestError(rename, accountErrorMessage);

    function open() {
        setNickname(props.passkey.nickname ?? '');
        rename.reset();
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (rename.pending()) return;
        const result = await rename.run(nickname().trim() || null);
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog account-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>{`Rename ${passkeyLabel(props.passkey)}`}</h2>
            <form onSubmit={onSubmit}>
                <label for={`${titleId}-name`}>Name</label>
                <input
                    id={`${titleId}-name`}
                    type={'text'}
                    value={nickname()}
                    maxlength={NICKNAME_MAX_LENGTH}
                    autocomplete={'off'}
                    disabled={rename.pending()}
                    onInput={(e) => setNickname(e.currentTarget.value)}
                />
                <p class={'confirm-dialog-error'} role={'alert'}>
                    {error()}
                </p>
                <div class={'confirm-dialog-actions'}>
                    <button
                        type={'button'}
                        onClick={() => toggleDialog(dialog, false)}
                    >
                        Cancel
                    </button>
                    <button type={'submit'} disabled={rename.pending()}>
                        Save
                    </button>
                </div>
            </form>
        </dialog>
    );
}
