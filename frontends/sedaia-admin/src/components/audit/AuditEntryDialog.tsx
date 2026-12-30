import {
    createEffect,
    createMemo,
    createUniqueId,
    Errored,
    For,
    Loading,
    Show,
    useContext,
} from 'solid-js';
import type { AdminAuditEntry } from '@sedaia/types/api/v2/responses';
import { auditErrorMessage, getAuditEntry } from '~/api';
import { describeUserAgent } from '~/lib/account';
import { actionLabel, canReviewAudit, reviewLabel } from '~/lib/audit';
import { formatTime } from '~/lib/dates';
import { toggleDialog } from '~/lib/dialog';
import { SessionContext } from '~/lib/session';
import { actorName } from './AuditTable';
import ReportEntry from './ReportEntry';
import ReviewActions from './ReviewActions';

/** One field of an entry, left out when the API sent nothing for it. */
function Field(props: { name: string; value: string | null | undefined }) {
    return (
        <Show when={props.value}>
            <div>
                <dt>{props.name}</dt>
                <dd>{props.value}</dd>
            </div>
        </Show>
    );
}

/** Everything the API answered of an entry. */
function EntryFields(props: { entry: AdminAuditEntry }) {
    const actor = () => {
        const account = props.entry.actor;
        return account
            ? `${account.displayName} (${account.username})`
            : actorName(props.entry);
    };
    const subject = () => {
        const account = props.entry.subject;
        return account && `${account.displayName} (${account.username})`;
    };

    return (
        <>
            <dl class={'audit-fields'}>
                <Field name={'Entry'} value={String(props.entry.id)} />
                <Field
                    name={'Time'}
                    value={formatTime(props.entry.occurredAt)}
                />
                <Field name={'Who'} value={actor()} />
                <Field
                    name={'Recorded username'}
                    value={props.entry.username}
                />
                <Field
                    name={'Action'}
                    value={actionLabel(props.entry.action)}
                />
                <Field name={'Action name'} value={props.entry.action} />
                <Field name={'Result'} value={props.entry.result} />
                <Field name={'Account acted on'} value={subject()} />
                <Field name={'IP address'} value={props.entry.ip} />
                <Field
                    name={'Device'}
                    value={
                        props.entry.userAgent === null
                            ? null
                            : describeUserAgent(props.entry.userAgent)
                    }
                />
                <Field name={'User agent'} value={props.entry.userAgent} />
                <Field name={'Session'} value={props.entry.sessionId} />
                <Field name={'CI key'} value={props.entry.apiKeyId} />
                <Field
                    name={'Review'}
                    value={
                        props.entry.review && reviewLabel(props.entry.review)
                    }
                />
            </dl>
            <h3>Details</h3>
            <pre class={'audit-details'}>
                {JSON.stringify(props.entry.details, null, 2)}
            </pre>
        </>
    );
}

/** The loaded entry: its fields, its reviews and what the reader's role may do about it. */
function EntryDetail(props: { id: number }) {
    const session = useContext(SessionContext);
    const data = createMemo(() => getAuditEntry(props.id));
    const full = () => canReviewAudit(session?.session().role);

    return (
        <Show when={data()}>
            {(loaded) => (
                <>
                    <EntryFields entry={loaded().entry} />
                    <Show when={loaded().reviews.length > 0}>
                        <h3>Reviews</h3>
                        <ul class={'audit-reviews'}>
                            <For
                                each={loaded().reviews}
                                keyed={(review) => review.id}
                            >
                                {(review) => (
                                    <li>
                                        <strong>
                                            {reviewLabel(review().status)}
                                        </strong>{' '}
                                        by{' '}
                                        {review().reviewer?.displayName ??
                                            'a deleted account'}
                                        , {formatTime(review().createdAt)}
                                        <Show when={review().note}>
                                            <p>{review().note}</p>
                                        </Show>
                                    </li>
                                )}
                            </For>
                        </ul>
                    </Show>
                    <Show
                        when={full()}
                        fallback={
                            <ReportEntry
                                entry={loaded().entry}
                                reviews={loaded().reviews}
                            />
                        }
                    >
                        <ReviewActions entry={loaded().entry} />
                    </Show>
                </>
            )}
        </Show>
    );
}

/** A modal with the entry `entryId` names; it is closed while there is none. */
export default function AuditEntryDialog(props: {
    entryId: number | undefined;
    /** Called when the user closes it. */
    onClose: () => void;
}) {
    let dialog!: HTMLDialogElement;
    const titleId = `audit-entry-title-${createUniqueId()}`;

    createEffect(
        () => props.entryId !== undefined,
        (open) => toggleDialog(dialog, open),
    );

    function close() {
        toggleDialog(dialog, false);
        props.onClose();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog audit-entry-dialog'}
            aria-labelledby={titleId}
            // Escape closes it without the button
            onClose={(e) => {
                if (e.target === dialog) props.onClose();
            }}
        >
            <h2 id={titleId}>Entry details</h2>
            {/* Keyed, so another entry starts with no error, note or result */}
            <Show when={props.entryId} keyed>
                {(id) => (
                    <Errored
                        fallback={(error) => (
                            <p class={'form-error'} role={'alert'}>
                                {auditErrorMessage(error())}
                            </p>
                        )}
                    >
                        <Loading
                            fallback={
                                <p class={'field-note'}>Loading the entry…</p>
                            }
                        >
                            <EntryDetail id={id} />
                        </Loading>
                    </Errored>
                )}
            </Show>
            <div class={'confirm-dialog-actions'}>
                <button type={'button'} onClick={close}>
                    Close
                </button>
            </div>
        </dialog>
    );
}
