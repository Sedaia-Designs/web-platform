import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { Show } from 'solid-js';
import { localToday } from '~/lib/dates';
import { publishState } from '~/lib/renders/publish';

/**
 * The editor's Publishing fieldset: the mature and hidden flags, which a save sends, and the
 * schedule, which only publishing uses. A scheduled render, published for a later date, keeps its
 * schedule open: it can move to another date, go out today, or be unscheduled back to
 * unpublished. The publish buttons (PublishButtons) and what they would do (PublishNote) sit in
 * the form actions.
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
}) {
    const { savedDate, live } = publishState(props);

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
            </Show>
        </fieldset>
    );
}
