import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createRequest } from '@sedaia/api/solid';
import { createSignal, createUniqueId, untrack } from 'solid-js';
import { publishRender, renderErrorMessage } from '~/api';
import { localToday } from '~/lib/dates';
import { toggleDialog } from '~/lib/dialog';
import { publishDateProblem } from '~/lib/renders';
import { requestError } from '~/lib/request';

/**
 * Publishes a render from the list: today, or on a later date chosen here, the way the
 * editor's does.
 */
export default function PublishRenderDialog(props: {
    render: RenderResponse;
    /** Receives the function that opens the dialog, once, for the row's menu. */
    bindOpen: (open: () => void) => void;
    /** Called once the render is published, so the row revalidates. */
    onDone: () => void;
}) {
    let dialog!: HTMLDialogElement;
    const titleId = `render-publish-title-${createUniqueId()}`;
    const [publishDate, setPublishDate] = createSignal('');
    const scheduled = () => publishDate() > localToday();

    const publish = createRequest((date: string | null) =>
        publishRender(props.render.id, {
            updatedAt: props.render.updatedAt,
            publishDate: date,
        }),
    );
    const publishError = requestError(publish, renderErrorMessage);
    // A date problem found before sending, and whether the last run's error is from before
    // the dialog was last opened
    const [problem, setProblem] = createSignal<string>();
    const [stale, setStale] = createSignal(false);
    const error = () => problem() ?? (stale() ? undefined : publishError());

    function open() {
        setPublishDate(localToday());
        setProblem(undefined);
        setStale(true);
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (publish.pending()) return;
        const date = publishDate();
        // An empty date publishes today, so only a chosen date is checked
        const found = publishDateProblem(date !== '', date);
        setProblem(found);
        if (found !== undefined) return;

        setStale(false);
        const result = await publish.run(scheduled() ? date : null);
        if (!result) return;
        toggleDialog(dialog, false);
        props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'session-dialog step-up-dialog'}
            aria-labelledby={titleId}
        >
            <h2 id={titleId}>
                {scheduled() ? 'Schedule' : 'Publish'}{' '}
                {props.render.displayName}?
            </h2>
            <p>
                {scheduled()
                    ? `It goes public on ${publishDate()}. Its files move to the CDN now.`
                    : 'It goes public today.'}{' '}
                Choose a later date to schedule it. Once published, its date and
                image can't be changed.
            </p>
            <form onSubmit={onSubmit}>
                <input
                    type={'date'}
                    name={'publishDate'}
                    aria-label={'Publish date'}
                    min={localToday()}
                    value={publishDate()}
                    onInput={(e) => setPublishDate(e.currentTarget.value)}
                    disabled={publish.pending()}
                />
                <p class={'step-up-error'} role={'alert'}>
                    {error()}
                </p>
                <div class={'step-up-actions'}>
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
