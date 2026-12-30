import { createRequest } from '@sedaia/api/solid';
import { Anchor } from '@sedaia/ui/solid';
import { Show, useContext } from 'solid-js';
import type {
    AdminInviteResponse,
    AdminInviteState,
    AdminUser,
} from '@sedaia/types/api/v2/responses';
import type { AccountRole } from '@sedaia/types/database';
import {
    disableUser,
    enableUser,
    resendInvite,
    revokeInvite,
    usersErrorMessage,
} from '~/api';
import { formatTime } from '~/lib/dates';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';
import { paths } from '~/router';
import ConfirmUserDialog from './ConfirmUserDialog';

const ROLE_NAMES: Record<AccountRole, string> = {
    root: 'Root',
    sudoer: 'Sudoer',
    user: 'User',
};

const INVITE_NAMES: Record<AdminInviteState, string> = {
    none: 'None',
    open: 'Open',
    expired: 'Expired',
    used: 'Used',
    revoked: 'Revoked',
};

/**
 * The invite states a new invite applies to, on an account without a passkey. `used` covers an
 * invitee who opened the link but stopped before choosing a password; once they chose one, the
 * API refuses and the row shows why.
 */
const RESENDABLE: readonly AdminInviteState[] = [
    'open',
    'expired',
    'revoked',
    'used',
];

/** One account, with the actions its state allows. */
export default function UserRow(props: {
    user: AdminUser;
    /** Whether this is the signed-in user's account, which can't be disabled. */
    own: boolean;
    onResent: (result: AdminInviteResponse) => void;
    /** Called after a disable, enable or revoke, so the list revalidates. */
    onChange: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('UserRow needs the StepUp provider');
    }

    let openDisable!: () => void;
    let openRevoke!: () => void;
    const resend = createRequest(() =>
        stepUp.withElevation(() => resendInvite(props.user.id)),
    );
    // Answers true, as a successful call with no body would otherwise read as a failure
    const enable = createRequest(() =>
        stepUp.withElevation(() => enableUser(props.user.id)).then(() => true),
    );
    // Cancelling the step-up shows no error
    const error = () => {
        const cause = resend.error() ?? enable.error();
        return cause === undefined || isStepUpCancelled(cause)
            ? undefined
            : usersErrorMessage(cause);
    };

    // A disabled account's invite can't be resent, so enable it first
    const resendable = () =>
        !props.user.hasPasskey &&
        !props.user.disabled &&
        RESENDABLE.includes(props.user.invite.state);
    const revocable = () => resendable() && props.user.invite.state === 'open';
    const disableable = () =>
        !props.user.disabled && props.user.role !== 'root' && !props.own;

    async function onResend() {
        if (resend.pending()) return;
        enable.reset();
        const result = await resend.run();
        if (result) props.onResent(result);
    }

    async function onEnable() {
        if (enable.pending()) return;
        resend.reset();
        if (await enable.run()) props.onChange();
    }

    return (
        <tr data-disabled={props.user.disabled || undefined}>
            <td>
                <span class={'users-name'}>{props.user.displayName}</span>
                <span class={'users-username'}>{props.user.username}</span>
            </td>
            <td>{props.user.email ?? 'None'}</td>
            <td>{ROLE_NAMES[props.user.role]}</td>
            <td>
                {props.user.disabled
                    ? 'Disabled'
                    : props.user.hasPasskey
                      ? 'Active'
                      : 'Not set up'}
            </td>
            <td>{INVITE_NAMES[props.user.invite.state]}</td>
            <td>
                {props.user.invite.expiresAt === null
                    ? '-'
                    : formatTime(props.user.invite.expiresAt)}
            </td>
            <td>
                <div class={'users-actions'}>
                    <Anchor
                        href={String(
                            paths.dashboard.audit({ user: props.user.id }),
                        )}
                        aria-label={`Activity of ${props.user.username}`}
                    >
                        Activity
                    </Anchor>
                    <Show when={resendable()}>
                        <button
                            type={'button'}
                            disabled={resend.pending()}
                            aria-label={`Resend the invite to ${props.user.username}`}
                            onClick={onResend}
                        >
                            Resend
                        </button>
                    </Show>
                    <Show when={revocable()}>
                        <button
                            type={'button'}
                            class={'danger'}
                            aria-label={`Revoke the invite to ${props.user.username}`}
                            onClick={() => openRevoke()}
                        >
                            Revoke invite
                        </button>
                    </Show>
                    <Show when={disableable()}>
                        <button
                            type={'button'}
                            class={'danger'}
                            aria-label={`Disable ${props.user.username}`}
                            onClick={() => openDisable()}
                        >
                            Disable
                        </button>
                    </Show>
                    <Show when={props.user.disabled}>
                        <button
                            type={'button'}
                            disabled={enable.pending()}
                            aria-label={`Enable ${props.user.username}`}
                            onClick={onEnable}
                        >
                            Enable
                        </button>
                    </Show>
                </div>
                <Show when={error()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>
                <ConfirmUserDialog
                    title={`Disable ${props.user.username}?`}
                    message={
                        'They are signed out at once, any open invite is revoked, and they ' +
                        "can't sign in until the account is enabled."
                    }
                    confirmLabel={'Disable'}
                    action={() => disableUser(props.user.id)}
                    bindOpen={(open) => (openDisable = open)}
                    onDone={props.onChange}
                />
                <ConfirmUserDialog
                    title={`Revoke the invite to ${props.user.username}?`}
                    message={'The emailed link stops working at once.'}
                    confirmLabel={'Revoke invite'}
                    action={() => revokeInvite(props.user.id)}
                    bindOpen={(open) => (openRevoke = open)}
                    onDone={props.onChange}
                />
            </td>
        </tr>
    );
}
