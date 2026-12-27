import { For, Show } from 'solid-js';
import type { AdminAuditEntry } from '@sedaia/types/api/v2/responses';
import { actionLabel, reviewLabel } from '~/lib/audit';
import { formatTime } from '~/lib/dates';

/** Who an entry is by: the account's name, else the username typed, else unknown. */
export function actorName(entry: AdminAuditEntry): string {
    return entry.actor?.displayName ?? entry.username ?? 'Unknown';
}

/** The entries, newest first. A row opens its details; the IP column is for sudoers. */
export default function AuditTable(props: {
    entries: AdminAuditEntry[];
    /** Whether the reader is a sudoer or root. */
    full: boolean;
    onOpen: (id: number) => void;
}) {
    return (
        <div class={'data-table-scroll'}>
            <table class={'data-table audit-table'}>
                <thead>
                    <tr>
                        <th>Time</th>
                        <th>Who</th>
                        <th>Action</th>
                        <th>Result</th>
                        <Show when={props.full}>
                            <th>IP</th>
                        </Show>
                        <th>Review</th>
                    </tr>
                </thead>
                <tbody>
                    <For
                        each={props.entries}
                        keyed={(entry) => entry.id}
                        fallback={
                            <tr>
                                <td colspan={props.full ? 6 : 5}>
                                    No activity to show.
                                </td>
                            </tr>
                        }
                    >
                        {(entry) => (
                            <tr onClick={() => props.onOpen(entry().id)}>
                                <td>{formatTime(entry().occurredAt)}</td>
                                <td>{actorName(entry())}</td>
                                <td>
                                    {/* Its click reaches the row, for the keyboard */}
                                    <button
                                        type={'button'}
                                        class={'audit-open'}
                                    >
                                        {actionLabel(entry().action)}
                                    </button>
                                </td>
                                <td>
                                    <span
                                        class={'badge audit-badge'}
                                        data-result={entry().result}
                                    >
                                        {entry().result}
                                    </span>
                                </td>
                                <Show when={props.full}>
                                    <td>{entry().ip}</td>
                                </Show>
                                <td>
                                    <Show when={entry().review}>
                                        {(review) => (
                                            <span
                                                class={'badge audit-badge'}
                                                data-review={review()}
                                            >
                                                {reviewLabel(review())}
                                            </span>
                                        )}
                                    </Show>
                                </td>
                            </tr>
                        )}
                    </For>
                </tbody>
            </table>
        </div>
    );
}
