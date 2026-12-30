import { createRequest } from '@sedaia/api/solid';
import { createSignal, createUniqueId, untrack, useContext } from 'solid-js';
import type { AdminInviteResponse } from '@sedaia/types/api/v2/responses';
import { inviteUser, usersErrorMessage, type UserInvite } from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

// These mirror the API's checks (services/api-worker/src/v2/admin/users/index.ts)
const USERNAME_MAX_LENGTH = 64;
const USERNAME_PATTERN = /^[a-z0-9_-]+$/;
const DISPLAY_NAME_MAX_LENGTH = 100;
const EMAIL_MIN_LENGTH = 3;
const EMAIL_MAX_LENGTH = 254;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+$/;

/** The first field of a trimmed invite that the API would refuse, as a message. */
function invalid(invite: UserInvite): string | undefined {
    const { username, displayName, email } = invite;
    if (
        !USERNAME_PATTERN.test(username) ||
        username.length > USERNAME_MAX_LENGTH
    ) {
        return `The username takes 1 to ${USERNAME_MAX_LENGTH} lowercase letters, digits, - and _.`;
    }
    const nameLength = [...displayName].length;
    if (nameLength < 1 || nameLength > DISPLAY_NAME_MAX_LENGTH) {
        return `The display name takes 1 to ${DISPLAY_NAME_MAX_LENGTH} characters.`;
    }
    const emailLength = [...email].length;
    if (
        emailLength < EMAIL_MIN_LENGTH ||
        emailLength > EMAIL_MAX_LENGTH ||
        !EMAIL_PATTERN.test(email)
    ) {
        return 'Enter a valid email address.';
    }
    return undefined;
}

/**
 * Invites a new account behind a passkey step-up. It closes once the account is saved; the list
 * says whether the email went out.
 */
export default function InviteDialog(props: {
    /** Receives the function that opens the dialog, once, for the list's button. */
    bindOpen: (open: () => void) => void;
    onDone: (result: AdminInviteResponse) => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('InviteDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `user-invite-title-${createUniqueId()}`;
    const [username, setUsername] = createSignal('');
    const [displayName, setDisplayName] = createSignal('');
    const [email, setEmail] = createSignal('');
    const [role, setRole] = createSignal<UserInvite['role']>('user');
    const [problem, setProblem] = createSignal<string>();
    const [stale, setStale] = createSignal(false);

    const invite = createRequest((body: UserInvite) =>
        stepUp.withElevation(() => inviteUser(body)),
    );
    // Cancelling the step-up leaves the form as it was, with no error
    const error = () => {
        const cause = invite.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return usersErrorMessage(cause);
    };

    function open() {
        setUsername('');
        setDisplayName('');
        setEmail('');
        setRole('user');
        setProblem(undefined);
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (invite.pending()) return;
        const body: UserInvite = {
            username: username().trim(),
            displayName: displayName().trim(),
            email: email().trim(),
            role: role(),
        };
        const found = invalid(body);
        setProblem(found);
        setStale(true);
        if (found !== undefined) return;
        setStale(false);
        const result = await invite.run(body);
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone(result);
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog invite-user-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>Invite user</h2>
            <form onSubmit={onSubmit} novalidate>
                <label for={`${titleId}-username`}>Username</label>
                <input
                    id={`${titleId}-username`}
                    type={'text'}
                    value={username()}
                    maxlength={USERNAME_MAX_LENGTH}
                    autocomplete={'off'}
                    autocapitalize={'none'}
                    spellcheck={'false'}
                    required
                    disabled={invite.pending()}
                    onInput={(e) => setUsername(e.currentTarget.value)}
                />
                <label for={`${titleId}-name`}>Display name</label>
                <input
                    id={`${titleId}-name`}
                    type={'text'}
                    value={displayName()}
                    maxlength={DISPLAY_NAME_MAX_LENGTH}
                    autocomplete={'off'}
                    required
                    disabled={invite.pending()}
                    onInput={(e) => setDisplayName(e.currentTarget.value)}
                />
                <label for={`${titleId}-email`}>Email</label>
                <input
                    id={`${titleId}-email`}
                    type={'email'}
                    value={email()}
                    maxlength={EMAIL_MAX_LENGTH}
                    autocomplete={'off'}
                    required
                    disabled={invite.pending()}
                    onInput={(e) => setEmail(e.currentTarget.value)}
                />
                <fieldset>
                    <legend>Role</legend>
                    <label>
                        <input
                            type={'radio'}
                            name={`${titleId}-role`}
                            value={'user'}
                            checked={role() === 'user'}
                            onChange={() => setRole('user')}
                        />
                        User
                    </label>
                    <label>
                        <input
                            type={'radio'}
                            name={`${titleId}-role`}
                            value={'sudoer'}
                            checked={role() === 'sudoer'}
                            onChange={() => setRole('sudoer')}
                        />
                        Sudoer
                    </label>
                </fieldset>
                <p class={'confirm-dialog-error'} role={'alert'}>
                    {problem() ?? error()}
                </p>
                <div class={'confirm-dialog-actions'}>
                    <button
                        type={'button'}
                        onClick={() => toggleDialog(dialog, false)}
                    >
                        Cancel
                    </button>
                    <button type={'submit'} disabled={invite.pending()}>
                        Send invite
                    </button>
                </div>
            </form>
        </dialog>
    );
}
