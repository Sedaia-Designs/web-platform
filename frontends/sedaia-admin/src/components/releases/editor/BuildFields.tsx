import { createUniqueId, Show } from 'solid-js';
import {
    BUILD_KEY_PATTERN,
    BUILD_NOTES_MAX_LENGTH,
    FILE_NAME_PATTERN,
    type BuildForm,
} from '~/lib/releases/editor';

/**
 * A build's key (multi-build projects only), label, notes and file name. The inputs belong to
 * `form`, an id no element has, so they stay out of the release form: Enter and the browser's
 * validation don't submit or hold it. Enter in a one-line field calls `onEnter` instead.
 */
export default function BuildFields(props: {
    form: string;
    values: BuildForm;
    onInput: (field: keyof BuildForm, value: string) => void;
    onEnter: () => void;
    multiBuild: boolean;
    /** Whether the key and file name are locked: published, or the release is scheduled. */
    locked: boolean;
    disabled: boolean;
    /** Receives each input, so the row can check them before saving. */
    inputRef?: (el: HTMLInputElement | HTMLTextAreaElement) => void;
}) {
    const id = createUniqueId();
    const enter = (e: KeyboardEvent) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        props.onEnter();
    };

    return (
        <div class={'build-fields'}>
            <Show when={props.multiBuild}>
                <label for={`${id}-key`}>Key</label>
                <input
                    id={`${id}-key`}
                    ref={(el) => props.inputRef?.(el)}
                    form={props.form}
                    required
                    maxlength={64}
                    pattern={BUILD_KEY_PATTERN}
                    title={
                        'Letters, digits, ".", "_" and "-", starting with a letter or digit'
                    }
                    value={props.values.buildKey}
                    disabled={props.disabled || props.locked}
                    onInput={(e) =>
                        props.onInput('buildKey', e.currentTarget.value)
                    }
                    onKeyDown={enter}
                />
            </Show>
            <label for={`${id}-label`}>Label</label>
            <input
                id={`${id}-label`}
                ref={(el) => props.inputRef?.(el)}
                form={props.form}
                required
                maxlength={100}
                value={props.values.label}
                disabled={props.disabled}
                onInput={(e) => props.onInput('label', e.currentTarget.value)}
                onKeyDown={enter}
            />
            <label for={`${id}-file`}>File name</label>
            <input
                id={`${id}-file`}
                ref={(el) => props.inputRef?.(el)}
                form={props.form}
                class={'build-file-name'}
                required
                maxlength={255}
                pattern={FILE_NAME_PATTERN}
                title={
                    'Letters, digits, ".", "_", "+" and "-", starting with a letter or digit'
                }
                value={props.values.fileName}
                disabled={props.disabled || props.locked}
                onInput={(e) =>
                    props.onInput('fileName', e.currentTarget.value)
                }
                onKeyDown={enter}
            />
            <label for={`${id}-notes`}>Notes</label>
            <textarea
                id={`${id}-notes`}
                ref={(el) => props.inputRef?.(el)}
                form={props.form}
                rows={2}
                maxlength={BUILD_NOTES_MAX_LENGTH}
                value={props.values.notes}
                disabled={props.disabled}
                onInput={(e) => props.onInput('notes', e.currentTarget.value)}
            />
        </div>
    );
}
