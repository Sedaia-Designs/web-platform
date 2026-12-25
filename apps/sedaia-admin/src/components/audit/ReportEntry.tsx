import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import { Anchor } from '@sedaia/ui/solid';
import { createSignal, createUniqueId, Show, useContext } from 'solid-js';
import type {
    AdminAuditEntry,
    AdminAuditReview,
} from '@sedaia/types/api/v2/responses';
import {
    accountErrorMessage,
    auditErrorMessage,
    getAuditEntry,
    listAuditEntries,
    postAuditReview,
    revokeAccountSession,
    revokeOtherSessions,
} from '~/api';
import { canReport } from '~/lib/audit';
import { requestError } from '~/lib/request';
import { SessionContext } from '~/lib/session';
import { paths } from '~/router';

const NOTE_MAX_LENGTH = 1000;

/** What to do after a report: sign sessions out and change the password. */
function Remedies(props: { sessionId: string | null }) {
    const signOut = createRequest((id: string) =>
        revokeAccountSession(id).then(() => true),
    );
    const signOutOthers = createRequest(() => revokeOtherSessions());
    const signOutError = requestError(signOut, accountErrorMessage);
    const othersError = requestError(signOutOthers, accountErrorMessage);

    return (
        <>
            <p class={'form-status'} role={'status'}>
                Reported. A sudoer has been told. Secure your account:
            </p>
            <div class={'audit-buttons'}>
                <Show when={props.sessionId}>
                    {(id) => (
                        <button
                            type={'button'}
                            class={'danger'}
                            disabled={signOut.pending()}
                            onClick={() => void signOut.run(id())}
                        >
                            Sign out that session
                        </button>
                    )}
                </Show>
                <button
                    type={'button'}
                    class={'danger'}
                    disabled={signOutOthers.pending()}
                    onClick={() => void signOutOthers.run()}
                >
                    Sign out every other session
                </button>
                <Anchor href={String(paths.dashboard.account())}>
                    Change your password
                </Anchor>
            </div>
            <Show when={signOutError() ?? othersError()}>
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
            <Show when={signOutOthers.data()}>
                <p class={'form-status'} role={'status'}>
                    Signed out your other sessions.
                </p>
            </Show>
        </>
    );
}

/** A user's "this wasn't me" for one of their own entries, then the remedies. */
export default function ReportEntry(props: {
    entry: AdminAuditEntry;
    reviews: AdminAuditReview[];
}) {
    const session = useContext(SessionContext);
    const noteId = `audit-report-${createUniqueId()}`;
    const [note, setNote] = createSignal('');

    const report = createRequest(async () => {
        const text = note().trim();
        await postAuditReview(props.entry.id, {
            status: 'reported',
            ...(text ? { note: text } : {}),
        });
        return true;
    });
    const error = requestError(report, auditErrorMessage);

    const reportable = () =>
        canReport(
            props.entry,
            session?.session().username,
            session?.session().role,
            props.reviews,
        );

    async function onReport() {
        if (report.pending() || !(await report.run())) return;
        revalidate([
            getAuditEntry.keyFor(props.entry.id),
            listAuditEntries.key,
        ]);
    }

    return (
        <section class={'audit-actions'} aria-label={'Actions'}>
            <Show
                when={report.data()}
                fallback={
                    <Show when={reportable()}>
                        <label for={noteId}>
                            Don't recognise this? Add a note (optional)
                        </label>
                        <textarea
                            id={noteId}
                            maxlength={NOTE_MAX_LENGTH}
                            value={note()}
                            disabled={report.pending()}
                            onInput={(e) => setNote(e.currentTarget.value)}
                        />
                        <div class={'audit-buttons'}>
                            <button
                                type={'button'}
                                class={'danger'}
                                disabled={report.pending()}
                                onClick={() => void onReport()}
                            >
                                Report
                            </button>
                        </div>
                    </Show>
                }
            >
                <Remedies sessionId={props.entry.sessionId} />
            </Show>
            <Show when={error()}>
                {(message) => (
                    <p class={'form-error'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
        </section>
    );
}
