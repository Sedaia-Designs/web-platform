import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import { Anchor } from '@sedaia/ui/solid';
import { createSignal, createUniqueId, For, Show, useContext } from 'solid-js';
import type { AdminAuditEntry } from '@sedaia/types/api/v2/responses';
import type { AuditReviewStatus } from '@sedaia/types/database';
import {
    auditErrorMessage,
    disableUser,
    getAuditEntry,
    listAuditEntries,
    postAuditReview,
    revokeAuditSession,
} from '~/api';
import { ciKeyProject, isOwnEntry } from '~/lib/audit';
import { SessionContext } from '~/lib/session';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';
import { paths } from '~/router';
import ConfirmUserDialog from '~/components/users/ConfirmUserDialog';

const NOTE_MAX_LENGTH = 1000;

const REVIEW_BUTTONS: [AuditReviewStatus, string][] = [
    ['flagged', 'Flag'],
    ['acknowledged', 'Acknowledge'],
    ['resolved', 'Resolve'],
];

/**
 * What a sudoer or root may do about an entry. Reviews change nothing outside the log, so only
 * signing out a session and disabling an account ask for a passkey.
 */
export default function ReviewActions(props: { entry: AdminAuditEntry }) {
    const session = useContext(SessionContext);
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('ReviewActions needs the StepUp provider');
    }

    let openDisable!: () => void;
    const noteId = `audit-note-${createUniqueId()}`;
    const [note, setNote] = createSignal('');
    const [disabled, setDisabled] = createSignal(false);

    const refresh = () =>
        revalidate([
            getAuditEntry.keyFor(props.entry.id),
            listAuditEntries.key,
        ]);

    const review = createRequest(async (status: AuditReviewStatus) => {
        const text = note().trim();
        await postAuditReview(props.entry.id, {
            status,
            ...(text ? { note: text } : {}),
        });
        return true;
    });
    const signOut = createRequest(() =>
        stepUp
            .withElevation(() => revokeAuditSession(props.entry.id))
            .then(() => true),
    );
    // Cancelling the step-up shows no error
    const error = () => {
        const cause = review.error() ?? signOut.error();
        return cause === undefined || isStepUpCancelled(cause)
            ? undefined
            : auditErrorMessage(cause);
    };

    /** The account to offer to disable: the actor, unless that is the reader. */
    const disableable = () =>
        isOwnEntry(props.entry, session?.session().username)
            ? undefined
            : (props.entry.actor ?? undefined);

    async function onReview(status: AuditReviewStatus) {
        if (review.pending()) return;
        signOut.reset();
        if (!(await review.run(status))) return;
        setNote('');
        refresh();
    }

    async function onSignOut() {
        if (signOut.pending()) return;
        review.reset();
        if (await signOut.run()) refresh();
    }

    return (
        <section class={'audit-actions'} aria-label={'Actions'}>
            <label for={noteId}>Note (optional)</label>
            <textarea
                id={noteId}
                maxlength={NOTE_MAX_LENGTH}
                value={note()}
                disabled={review.pending()}
                onInput={(e) => setNote(e.currentTarget.value)}
            />
            <div class={'audit-buttons'}>
                <For each={REVIEW_BUTTONS}>
                    {([status, label]) => (
                        <button
                            type={'button'}
                            disabled={review.pending()}
                            onClick={() => void onReview(status)}
                        >
                            {label}
                        </button>
                    )}
                </For>
            </div>
            <div class={'audit-buttons'}>
                <Show when={props.entry.sessionId}>
                    <button
                        type={'button'}
                        class={'danger'}
                        disabled={signOut.pending()}
                        onClick={() => void onSignOut()}
                    >
                        Sign out this session
                    </button>
                </Show>
                <Show when={disableable()}>
                    <button
                        type={'button'}
                        class={'danger'}
                        onClick={() => openDisable()}
                    >
                        Disable account
                    </button>
                </Show>
                <Show when={ciKeyProject(props.entry)}>
                    {(slug) => (
                        <Anchor
                            href={String(
                                paths.dashboard.releases(slug()).settings(),
                            )}
                        >
                            Revoke the CI key
                        </Anchor>
                    )}
                </Show>
            </div>
            <Show when={error()}>
                {(message) => (
                    <p class={'form-error'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
            <Show when={signOut.data()}>
                <p class={'form-status'} role={'status'}>
                    Signed out that session.
                </p>
            </Show>
            <Show when={disabled()}>
                <p class={'form-status'} role={'status'}>
                    Disabled the account.
                </p>
            </Show>
            <Show when={disableable()}>
                {(actor) => (
                    <ConfirmUserDialog
                        title={`Disable ${actor().username}?`}
                        message={
                            'They are signed out at once, any open invite is revoked, and ' +
                            "they can't sign in until the account is enabled."
                        }
                        confirmLabel={'Disable'}
                        action={() => disableUser(actor().id)}
                        bindOpen={(open) => (openDisable = open)}
                        onDone={() => {
                            setDisabled(true);
                            refresh();
                        }}
                    />
                )}
            </Show>
        </section>
    );
}
