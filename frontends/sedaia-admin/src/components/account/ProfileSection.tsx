import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import type { AccountResponse } from '@sedaia/types/api/v2/responses';
import type { AccountRole } from '@sedaia/types/database';
import { createSignal, Show } from 'solid-js';
import {
    accountErrorMessage,
    getAccount,
    requireUser,
    updateDisplayName,
} from '~/api';
import { formatTime } from '~/lib/dates';
import { requestError } from '~/lib/request';
import EmailForm from './EmailForm';

/** Longest display name, matching `DISPLAY_NAME_MAX_LENGTH` in the API. */
const DISPLAY_NAME_MAX_LENGTH = 100;

const ROLE_NAMES: Record<AccountRole, string> = {
    root: 'Root',
    sudoer: 'Sudoer',
    user: 'User',
};

/**
 * The account's details, with its display name and email address editable. Saving refreshes the session too, so
 * the ribbon shows the new name.
 */
export default function ProfileSection(props: { account: AccountResponse }) {
    // Follows the saved name whenever the account refetches, and holds edits in between
    const [name, setName] = createSignal(() => props.account.displayName);
    const [saved, setSaved] = createSignal(false);
    const save = createRequest((displayName: string) =>
        updateDisplayName(displayName),
    );
    const error = requestError(save, accountErrorMessage);
    const trimmed = () => name().trim();
    const changed = () =>
        trimmed() !== '' && trimmed() !== props.account.displayName;

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (save.pending() || !changed()) return;
        setSaved(false);
        const result = await save.run(trimmed());
        if (!result) return;
        setSaved(true);
        revalidate([getAccount.key, requireUser.key]);
    }

    return (
        <section
            class={'page-panel account-panel'}
            aria-labelledby={'account-profile'}
        >
            <h2 id={'account-profile'}>Profile</h2>
            <dl class={'account-details'}>
                <div>
                    <dt>Username</dt>
                    <dd>{props.account.username}</dd>
                </div>
                <div>
                    <dt>Role</dt>
                    <dd>{ROLE_NAMES[props.account.role]}</dd>
                </div>
                <div>
                    <dt>Member since</dt>
                    <dd>{formatTime(props.account.createdAt)}</dd>
                </div>
            </dl>
            <form class={'account-form'} onSubmit={onSubmit}>
                <label for={'account-display-name'}>Display name</label>
                <div class={'account-inline'}>
                    <input
                        id={'account-display-name'}
                        type={'text'}
                        value={name()}
                        maxlength={DISPLAY_NAME_MAX_LENGTH}
                        autocomplete={'name'}
                        required
                        disabled={save.pending()}
                        onInput={(e) => {
                            setSaved(false);
                            setName(e.currentTarget.value);
                        }}
                    />
                    <button
                        type={'submit'}
                        disabled={save.pending() || !changed()}
                    >
                        Save
                    </button>
                </div>
                <p class={'field-note'}>
                    Shown in the panel and in the passkey prompt. Your username
                    can't be changed.
                </p>
                <Show when={error()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>
                <Show when={saved()}>
                    <p class={'form-status'} role={'status'}>
                        Name saved.
                    </p>
                </Show>
            </form>
            <EmailForm
                email={props.account.email}
                pendingEmail={props.account.pendingEmail}
            />
        </section>
    );
}
