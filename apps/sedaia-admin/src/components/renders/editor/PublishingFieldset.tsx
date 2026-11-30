import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { Show } from 'solid-js';
import { localToday } from '~/lib/dates';

/**
 * The editor's Publishing fieldset: the mature and hidden flags, which a save sends, and the
 * schedule and Publish button, which only publishing uses.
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
    /** Why the schedule can't be published, found when Publish was pressed. */
    problem: string | undefined;
    onPublish: () => void;
}) {
    const creating = () => props.render === undefined;
    // A published render's date is part of its path (/<year>/renders/<slug>/), so it's fixed
    const published = () => (props.render?.publishDate ?? null) !== null;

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
                disabled={published()}
                onChange={(e) =>
                    props.onScheduledChange(e.currentTarget.checked)
                }
            />
            <Show
                when={!published()}
                fallback={
                    <output class={'publish-date'} for={'schedule-publish'}>
                        {(props.render?.publishDate ?? '') > localToday()
                            ? `Scheduled for ${props.render?.publishDate}`
                            : `Published ${props.render?.publishDate}`}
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
                        props.pending
                    }
                    aria-describedby={'publish-note'}
                    onClick={() => props.onPublish()}
                >
                    {props.scheduled ? 'Schedule Publish' : 'Publish'}
                </button>
                <p id={'publish-note'} class={'publish-note'}>
                    {creating()
                        ? 'Save the render first, then publish it.'
                        : props.imagePicked
                          ? 'Save the new image first, then publish it.'
                          : props.unsaved
                            ? 'Save your changes first, then publish.'
                            : props.scheduled
                              ? 'Publishes on the chosen date.'
                              : 'Publishes today.'}
                </p>
                <Show when={props.problem}>
                    {(message) => (
                        <p class={'form-error publish-note'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>
            </Show>
        </fieldset>
    );
}
