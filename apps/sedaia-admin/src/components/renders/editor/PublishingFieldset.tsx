import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { Show } from 'solid-js';
import { localToday } from '~/lib/dates';
import { publishState } from '~/lib/renders/publish';

/**
 * The editor's Publishing fieldset: the mature and hidden flags, which a save sends, and the
 * schedule and Publish button, which only publishing uses. A scheduled render, published for a
 * later date, keeps its schedule open: it can move to another date, go out today, or be
 * unscheduled back to unpublished. What the button would do is told by PublishNote, in the form
 * actions.
 */
export default function PublishingFieldset(props: {
    /** The render being edited, or none for a new one. */
    render: RenderResponse | undefined;
    mature: boolean;
    onMatureChange: (mature: boolean) => void;
    hidden: boolean;
    onHiddenChange: (hidden: boolean) => void;
    scheduled: boolean;
    onScheduledChange: (scheduled: boolean) => void;
    publishDate: string;
    onPublishDateChange: (date: string) => void;
    /** Whether an image is picked but not saved, which publishing would skip. */
    imagePicked: boolean;
    /** Whether the form has changes not saved yet, which publishing would skip. */
    unsaved: boolean;
    pending: boolean;
    /** Publishes, or for a scheduled render, moves it to the chosen schedule. */
    onPublish: () => void;
    onUnschedule: () => void;
}) {
    const { creating, savedDate, pendingSchedule, live, sameDate } =
        publishState(props);

    return (
        <fieldset class={'publishing'}>
            <legend>Publishing</legend>

            <label for={'mature'}>Mature</label>
            <input
                name={'mature'}
                id={'mature'}
                type={'checkbox'}
                checked={props.mature}
                onChange={(e) => props.onMatureChange(e.currentTarget.checked)}
            />

            <label for={'hidden'}>Hidden</label>
            <input
                name={'hidden'}
                id={'hidden'}
                type={'checkbox'}
                checked={props.hidden}
                onChange={(e) => props.onHiddenChange(e.currentTarget.checked)}
            />

            <label for={'schedule-publish'} class={'schedule'}>
                Schedule Publish
            </label>
            <input
                id={'schedule-publish'}
                type={'checkbox'}
                checked={props.scheduled}
                disabled={live()}
                onChange={(e) =>
                    props.onScheduledChange(e.currentTarget.checked)
                }
            />
            <Show
                when={!live()}
                fallback={
                    <output class={'publish-date'} for={'schedule-publish'}>
                        {`Published ${savedDate()}`}
                    </output>
                }
            >
                {/* No name: the date is sent by Publish, never by a save */}
                <input
                    id={'publish-date'}
                    class={'publish-date'}
                    type={'date'}
                    aria-label={'Publish date'}
                    min={localToday()}
                    disabled={!props.scheduled}
                    value={props.publishDate}
                    onInput={(e) =>
                        props.onPublishDateChange(e.currentTarget.value)
                    }
                />
                <button
                    type={'button'}
                    class={'button publish'}
                    // Publishing sends the saved render, so unsaved changes (or a picked image)
                    // would be left out, then cleared when it reloads
                    disabled={
                        creating() ||
                        props.imagePicked ||
                        props.unsaved ||
                        props.pending ||
                        (pendingSchedule() && sameDate())
                    }
                    aria-describedby={'publish-note'}
                    onClick={() => props.onPublish()}
                >
                    {pendingSchedule()
                        ? props.scheduled
                            ? 'Reschedule'
                            : 'Publish Now'
                        : props.scheduled
                          ? 'Schedule Publish'
                          : 'Publish'}
                </button>
                <Show when={pendingSchedule()}>
                    <button
                        type={'button'}
                        class={'button publish'}
                        disabled={props.unsaved || props.pending}
                        aria-describedby={'publish-note'}
                        onClick={() => props.onUnschedule()}
                    >
                        Unschedule
                    </button>
                </Show>
            </Show>
        </fieldset>
    );
}
