import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { Show } from 'solid-js';
import { publishState } from '~/lib/renders/publish';

/**
 * The form actions' Publish button, and Unschedule for a scheduled render. They use the schedule
 * chosen in the Publishing fieldset, and PublishNote says what they would do. A live render has
 * nothing left to publish, so it shows neither.
 */
export default function PublishButtons(props: {
    /** The render being edited, or none for a new one. */
    render: RenderResponse | undefined;
    scheduled: boolean;
    publishDate: string;
    /** Whether an image is picked but not saved, which publishing would skip. */
    imagePicked: boolean;
    /** Whether the form has changes not saved yet, which publishing would skip. */
    unsaved: boolean;
    /** Whether the render can't change: it's deleted, or the account may only read renders. */
    readOnly?: boolean;
    pending: boolean;
    /** Publishes, or for a scheduled render, moves it to the chosen schedule. */
    onPublish: () => void;
    onUnschedule: () => void;
}) {
    const { creating, pendingSchedule, live, sameDate, later } =
        publishState(props);

    return (
        <Show when={!live()}>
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
                    props.readOnly ||
                    (pendingSchedule() && sameDate())
                }
                aria-describedby={'publish-note'}
                onClick={() => props.onPublish()}
            >
                {pendingSchedule()
                    ? later()
                        ? 'Reschedule'
                        : 'Publish Now'
                    : later()
                      ? 'Schedule Publish'
                      : 'Publish'}
            </button>
            <Show when={pendingSchedule()}>
                <button
                    type={'button'}
                    class={'button publish'}
                    disabled={props.unsaved || props.pending || props.readOnly}
                    aria-describedby={'publish-note'}
                    onClick={() => props.onUnschedule()}
                >
                    Unschedule
                </button>
            </Show>
        </Show>
    );
}
