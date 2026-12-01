import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { Show } from 'solid-js';
import { publishState } from '~/lib/renders/publish';

/**
 * What the Publishing fieldset's button would do, or what has to happen before it can, and why
 * the last Publish press was turned back. It sits in the form actions; the publish buttons point
 * at it with aria-describedby="publish-note". A live render has nothing left to publish, so it
 * shows nothing.
 */
export default function PublishNote(props: {
    /** The render being edited, or none for a new one. */
    render: RenderResponse | undefined;
    scheduled: boolean;
    publishDate: string;
    /** Whether an image is picked but not saved, which publishing would skip. */
    imagePicked: boolean;
    /** Whether the form has changes not saved yet, which publishing would skip. */
    unsaved: boolean;
    /** Why the schedule can't be published, found when Publish was pressed. */
    problem: string | undefined;
}) {
    const { creating, savedDate, pendingSchedule, live, sameDate } =
        publishState(props);

    function note(): string {
        if (creating()) return 'Save the render first, then publish it.';
        if (props.imagePicked)
            return 'Save the new image first, then publish it.';
        if (pendingSchedule()) {
            if (props.unsaved) {
                return 'Save your changes first, then change the schedule.';
            }
            if (sameDate()) {
                return `Scheduled for ${savedDate()}. Choose another date to reschedule it.`;
            }
            return props.scheduled
                ? 'Moves it to the chosen date.'
                : 'Publishes it today instead.';
        }
        if (props.unsaved) return 'Save your changes first, then publish.';
        return props.scheduled
            ? 'Publishes on the chosen date.'
            : 'Publishes today.';
    }

    return (
        <Show when={!live()}>
            <p id={'publish-note'} class={'publish-note'}>
                {note()}
            </p>
            <Show when={props.problem}>
                {(message) => (
                    <p class={'form-error publish-note'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
        </Show>
    );
}
