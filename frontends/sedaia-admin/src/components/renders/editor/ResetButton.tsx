import { Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import type { Editable } from '~/lib/renders/editor';

/**
 * A button inside a text field that puts back its saved value; it shows only while the field
 * differs from it. Focus returns to the field, since the button disappears once used.
 */
export default function ResetButton(props: {
    field: Editable;
    for: string;
    label: string;
}) {
    return (
        <Show when={props.field.modified()}>
            <button
                type={'button'}
                class={'reset-field'}
                aria-label={`Reset ${props.label}`}
                title={'Reset to the saved value'}
                onClick={() => {
                    props.field.reset();
                    document.getElementById(props.for)?.focus();
                }}
            >
                <IconBundle name={'reset'} />
            </button>
        </Show>
    );
}
