import { createRequest } from '@sedaia/api/solid';
import { Checkbox } from '@sedaia/ui/solid';
import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { createSignal, createUniqueId, untrack } from 'solid-js';
import { publishRelease, releaseErrorMessage } from '~/api';
import { today } from '~/lib/clock';
import { toggleDialog } from '~/lib/dialog';
import { publishDateProblem } from '~/lib/renders';
import { requestError } from '~/lib/request';
import type { ReleaseSummary } from '~/types';

/**
 * Publishes a draft release from the list: today, or on a later date chosen here. It offers the
 * Latest label, checked when the release would be its branch's highest version.
 */
export default function PublishReleaseDialog(props: {
    release: ReleaseSummary;
    /** Whether no published or scheduled release on the branch is higher. */
    highest: boolean;
    /** Receives the function that opens the dialog, once, for the row's menu. */
    bindOpen: (open: () => void) => void;
    /** Called once the release is published, so the list revalidates. */
    onDone: () => void;
}) {
    let dialog!: HTMLDialogElement;
    const titleId = `release-publish-title-${createUniqueId()}`;
    const [date, setDate] = createSignal('');
    const [latest, setLatest] = createSignal(false);
    const scheduled = () => date() > today();

    const publish = createRequest(
        (chosen: string | null, labels: ReleaseStatusLabel[]) =>
            publishRelease(props.release.id, {
                updatedAt: props.release.updatedAt,
                date: chosen,
                labels,
            }),
    );
    const publishError = requestError(publish, releaseErrorMessage);
    // A date problem found before sending, and whether the last run's error is from before the
    // dialog was last opened
    const [problem, setProblem] = createSignal<string>();
    const [stale, setStale] = createSignal(false);
    const error = () => problem() ?? (stale() ? undefined : publishError());

    function open() {
        setDate(today());
        setLatest(props.highest);
        setProblem(undefined);
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (publish.pending()) return;
        const chosen = date();
        // An empty date publishes today, so only a chosen date is checked
        const found = publishDateProblem(chosen !== '', chosen);
        setProblem(found);
        if (found !== undefined) return;

        setStale(false);
        const result = await publish.run(
            scheduled() ? chosen : null,
            latest() ? ['latest'] : [],
        );
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog publish-release-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>
                {scheduled() ? 'Schedule' : 'Publish'}{' '}
                {props.release.displayVersion}?
            </h2>
            <p>
                {scheduled()
                    ? `It goes public on ${date()}. Its files are copied to the CDN now.`
                    : 'It goes public today.'}{' '}
                Choose a later date to schedule it. Once published, its branch,
                version and files can't be changed.
            </p>
            <form onSubmit={onSubmit}>
                <input
                    type={'date'}
                    name={'publishDate'}
                    aria-label={'Publish date'}
                    min={today()}
                    value={date()}
                    onInput={(e) => setDate(e.currentTarget.value)}
                    disabled={publish.pending()}
                />
                <Checkbox
                    name={'latest'}
                    checked={latest()}
                    onChange={(e) => setLatest(e.currentTarget.checked)}
                    disabled={publish.pending()}
                >
                    Mark as Latest
                </Checkbox>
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
                    <button type={'submit'} disabled={publish.pending()}>
                        {scheduled() ? 'Schedule' : 'Publish'}
                    </button>
                </div>
            </form>
        </dialog>
    );
}
