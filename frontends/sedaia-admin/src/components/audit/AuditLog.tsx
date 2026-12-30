import { useSearchParams } from '@solidjs/router';
import {
    createMemo,
    createSignal,
    Errored,
    isPending,
    latest,
    Loading,
    Show,
    useContext,
} from 'solid-js';
import type { AdminAuditEntry } from '@sedaia/types/api/v2/responses';
import { auditErrorMessage, listAuditEntries } from '~/api';
import { canReviewAudit, parseAuditSearch } from '~/lib/audit';
import { SessionContext } from '~/lib/session';
import AuditEntryDialog from './AuditEntryDialog';
import AuditFilterBar from './AuditFilterBar';
import AuditTable from './AuditTable';

/**
 * The filters, the entries with **Load more**, and the open entry's dialog. The filters and
 * the open entry live in the URL, so a view can be linked.
 */
export default function AuditLog() {
    const session = useContext(SessionContext);
    const role = createMemo(() => session?.session().role);
    const full = () => canReviewAudit(role());

    const [params, setParams] = useSearchParams();
    const search = createMemo(() => parseAuditSearch(params, role()));
    // Compared by value, so opening an entry doesn't read the list again
    const filters = createMemo(() => search().filters, {
        equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    });
    const entryId = createMemo(() => search().entry);

    // Only the changed keys are written: the router merges them onto the URL it is heading to,
    // so a change made while the last one still loads doesn't undo it
    const write = (changed: Record<string, string | undefined>) =>
        setParams(changed, { replace: true });

    // Starts over at the first page when the filters change
    const [pageCount, setPageCount] = createSignal(() => {
        filters();
        return 1;
    });

    /** The first `pageCount` pages, each starting where the one before it ended. */
    const loaded = createMemo(async () => {
        const narrowed = filters();
        const count = pageCount();
        const first = await listAuditEntries(narrowed);
        const entries: AdminAuditEntry[] = [...first.entries];
        let before = first.nextBefore;
        for (let page = 1; page < count && before !== null; page++) {
            const next = await listAuditEntries(narrowed, before);
            entries.push(...next.entries);
            before = next.nextBefore;
        }
        return { entries, more: before !== null };
    });

    return (
        <section class={'page-panel audit-panel'} aria-label={'Entries'}>
            <AuditFilterBar
                // What was last chosen, also while its entries still load
                filters={latest(() => filters())}
                full={full()}
                onChange={write}
            />
            <Errored
                fallback={(error, reset) => (
                    <>
                        <p class={'form-error'} role={'alert'}>
                            {auditErrorMessage(error())}
                        </p>
                        <button type={'button'} onClick={reset}>
                            Try again
                        </button>
                    </>
                )}
            >
                <Loading
                    fallback={<p class={'field-note'}>Loading activity…</p>}
                >
                    <AuditTable
                        entries={loaded().entries}
                        full={full()}
                        onOpen={(id) => write({ entry: String(id) })}
                    />
                    <Show when={loaded().more}>
                        <button
                            type={'button'}
                            disabled={isPending(() => loaded())}
                            onClick={() => setPageCount((count) => count + 1)}
                        >
                            Load more
                        </button>
                    </Show>
                </Loading>
            </Errored>
            <AuditEntryDialog
                entryId={entryId()}
                onClose={() => write({ entry: undefined })}
            />
        </section>
    );
}
