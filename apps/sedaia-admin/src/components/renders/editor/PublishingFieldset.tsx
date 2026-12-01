import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { Show } from 'solid-js';
import { localToday } from '~/lib/dates';
import { publishState } from '~/lib/renders/publish';
import {Checkbox} from "@sedaia/ui/solid";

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
            <div class={'visibility-container'}>
                <div class={'visibility-option'}>
                    <Checkbox
                        name={'mature'}
                        checked={props.mature}
                        onChange={(e) =>
                            props.onMatureChange(e.currentTarget.checked)
                        }
                    >
                        Mature
                    </Checkbox>
                </div>
                <div class={'visibility-option'}>
                    <Checkbox
                        name={'hidden'}
                        checked={props.hidden}
                        onChange={(e) =>
                            props.onHiddenChange(e.currentTarget.checked)
                        }
                    >
                        Hidden
                    </Checkbox>
                </div>
            </div>

            <div class={'publish-container'}>
                <Show when={!live()}>
                    <Checkbox
                        name={'schedule-publish'}
                        checked={props.scheduled}
                        disabled={live()}
                        onChange={(e) =>
                            props.onScheduledChange(e.currentTarget.checked)
                        }
                    >
                        Schedule Publish
                    </Checkbox>
                </Show>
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
            </div>
        </fieldset>
    );
}
