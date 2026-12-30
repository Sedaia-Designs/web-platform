import { createRequest } from '@sedaia/api/solid';
import { Show, useContext } from 'solid-js';
import type { AdminInviteResponse } from '@sedaia/types/api/v2/responses';
import { resendInvite, usersErrorMessage } from '~/api';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

/** The last invite or resend, and whether it was a resend. */
export interface Invited {
    result: AdminInviteResponse;
    resent: boolean;
}

/** Whether the invite email went out, with **Resend** when it didn't. */
export default function InviteNotice(props: {
    notice: Invited;
    onResent: (result: AdminInviteResponse) => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('InviteNotice needs the StepUp provider');
    }

    const resend = createRequest((id: string) =>
        stepUp.withElevation(() => resendInvite(id)),
    );
    const error = () => {
        const cause = resend.error();
        return cause === undefined || isStepUpCancelled(cause)
            ? undefined
            : usersErrorMessage(cause);
    };

    async function onResend() {
        if (resend.pending()) return;
        const result = await resend.run(props.notice.result.id);
        if (result) props.onResent(result);
    }

    return (
        <div class={'users-notice'}>
            <Show
                when={!props.notice.result.emailSent}
                fallback={
                    <p class={'form-status'} role={'status'}>
                        {`Invite emailed to ${props.notice.result.email}.`}
                    </p>
                }
            >
                <p class={'form-error'} role={'alert'}>
                    {props.notice.resent
                        ? `The invite for ${props.notice.result.username} was renewed but the email couldn't be sent.`
                        : `The account was created but the email couldn't be sent.`}
                </p>
                <button
                    type={'button'}
                    disabled={resend.pending()}
                    aria-label={`Resend the invite to ${props.notice.result.username}`}
                    onClick={onResend}
                >
                    Resend
                </button>
            </Show>
            <Show when={error()}>
                {(message) => (
                    <p class={'form-error'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
        </div>
    );
}
