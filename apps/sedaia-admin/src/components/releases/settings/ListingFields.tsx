import { createUniqueId, For, Show } from 'solid-js';
import { type ChannelRow, type ListingForm } from '~/lib/releases/settings';
import type { ListingFieldSpec } from '~/types';

/**
 * A listing's inputs, one per field of its platform's specs: a text input, or for a `branch-map`
 * field a row per saved project branch with a Publish checkbox and a channel text box. The inputs
 * belong to `form`, an id no element has, so they stay out of the project form: Enter and the
 * browser's validation don't submit or hold it. Enter in a text input calls `onEnter` instead.
 */
export default function ListingFields(props: {
    form: string;
    specs: Record<string, ListingFieldSpec>;
    values: ListingForm;
    onText: (field: string, value: string) => void;
    onMap: (field: string, rows: ChannelRow[]) => void;
    onEnter: () => void;
    disabled: boolean;
    /** Receives each text input, so the row can check them before saving. */
    inputRef?: (el: HTMLInputElement) => void;
}) {
    const id = createUniqueId();
    const enter = (e: KeyboardEvent) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        props.onEnter();
    };

    return (
        <div class={'listing-fields'}>
            <For each={Object.entries(props.specs)} keyed={([name]) => name}>
                {(entry) => (
                    <Show
                        when={entry()[1].kind === 'branch-map'}
                        fallback={
                            <div class={'listing-field'}>
                                <label for={`${id}-${entry()[0]}`}>
                                    {entry()[1].label}
                                </label>
                                <input
                                    id={`${id}-${entry()[0]}`}
                                    ref={(el) => props.inputRef?.(el)}
                                    form={props.form}
                                    type={'text'}
                                    spellcheck={'false'}
                                    required={entry()[1].required}
                                    maxlength={200}
                                    placeholder={entry()[1].placeholder}
                                    value={props.values.texts[entry()[0]] ?? ''}
                                    disabled={props.disabled}
                                    onInput={(e) =>
                                        props.onText(
                                            entry()[0],
                                            e.currentTarget.value,
                                        )
                                    }
                                    onKeyDown={enter}
                                />
                                <Show when={entry()[1].help}>
                                    {(help) => (
                                        <p class={'field-note'}>{help()}</p>
                                    )}
                                </Show>
                            </div>
                        }
                    >
                        <ChannelMap
                            form={props.form}
                            spec={entry()[1]}
                            rows={props.values.maps[entry()[0]] ?? []}
                            onChange={(rows) => props.onMap(entry()[0], rows)}
                            disabled={props.disabled}
                        />
                    </Show>
                )}
            </For>
        </div>
    );
}

/** One row per saved branch: Publish, and the channel it publishes to. */
function ChannelMap(props: {
    form: string;
    spec: ListingFieldSpec;
    rows: readonly ChannelRow[];
    onChange: (rows: ChannelRow[]) => void;
    disabled: boolean;
}) {
    const update = (branch: string, patch: Partial<ChannelRow>) =>
        props.onChange(
            props.rows.map((row) =>
                row.branch === branch ? { ...row, ...patch } : row,
            ),
        );

    return (
        <div class={'listing-field channel-map'} role={'group'}>
            <p class={'channel-map-label'}>{props.spec.label}</p>
            <Show when={props.spec.help}>
                {(help) => <p class={'field-note'}>{help()}</p>}
            </Show>
            <For
                each={props.rows}
                keyed={(row) => row.branch}
                fallback={
                    <p class={'field-note'}>The project has no branches.</p>
                }
            >
                {(row) => (
                    <div class={'channel-row'}>
                        <label class={'channel-publish'}>
                            <input
                                form={props.form}
                                type={'checkbox'}
                                checked={row().publish}
                                disabled={props.disabled}
                                onChange={(e) =>
                                    update(row().branch, {
                                        publish: e.currentTarget.checked,
                                    })
                                }
                            />
                            {`Publish ${row().branch}`}
                        </label>
                        <input
                            form={props.form}
                            type={'text'}
                            spellcheck={'false'}
                            maxlength={64}
                            aria-label={`Channel of ${row().branch}`}
                            placeholder={props.spec.placeholder}
                            value={row().channel}
                            disabled={props.disabled || !row().publish}
                            onInput={(e) =>
                                update(row().branch, {
                                    channel: e.currentTarget.value,
                                })
                            }
                        />
                    </div>
                )}
            </For>
            <Show
                when={
                    props.rows.length > 0 &&
                    props.rows.every((row) => !row.publish)
                }
            >
                <p class={'field-note'}>
                    No branch is checked, so the first branch publishes to the
                    default channel.
                </p>
            </Show>
        </div>
    );
}
