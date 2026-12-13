import { renderMarkdown } from '@sedaia/lib';
import { createMemo, createSignal, flush, For, Show } from 'solid-js';
import { insertHeading, markdownBytes } from '~/lib/releases/editor';
import type { Editable } from '~/lib/renders/editor';
import ResetButton from '~/components/renders/editor/ResetButton';

type Tab = 'write' | 'preview';

/**
 * One Markdown document of a release (the changelog or the notes) as a fieldset: a Write tab
 * with the text, and a Preview tab showing it as `renderMarkdown` renders it on the sites. Preset
 * buttons insert a section heading at the caret, at the level the document's sections already
 * use. The size counter turns red past the API's limit.
 */
export default function MarkdownEditor(props: {
    /** The textarea's id; the tabs and panels take theirs from it. */
    id: string;
    legend: string;
    field: Editable;
    maxBytes: number;
    /** Section titles offered as heading buttons, such as `Added`. */
    presets?: readonly string[];
    placeholder?: string;
    /** Shows the text without letting it change, as for a release being deleted. */
    readOnly?: boolean;
}) {
    const [tab, setTab] = createSignal<Tab>('write');
    let textarea!: HTMLTextAreaElement;

    const bytes = createMemo(() => markdownBytes(props.field.value()));
    const over = () => bytes() > props.maxBytes;
    // Only rendered while the preview shows
    const preview = createMemo(() =>
        tab() === 'preview' ? renderMarkdown(props.field.value()) : '',
    );

    function insert(title: string) {
        const edit = insertHeading(
            props.field.value(),
            textarea.selectionStart,
            textarea.selectionEnd,
            title,
        );
        props.field.set(edit.text);
        // The textarea takes the new text on the flush; the caret can only be placed after it
        flush();
        textarea.focus();
        textarea.setSelectionRange(edit.caret, edit.caret);
    }

    const tabId = (name: Tab) => `${props.id}-${name}-tab`;
    const panelId = (name: Tab) => `${props.id}-${name}`;

    return (
        <fieldset class={'markdown-editor'}>
            <legend>{props.legend}</legend>

            <div class={'markdown-toolbar'}>
                <div
                    role={'tablist'}
                    class={'markdown-tabs'}
                    aria-label={`${props.legend} view`}
                >
                    <For each={['write', 'preview'] as const}>
                        {(name) => (
                            <button
                                type={'button'}
                                role={'tab'}
                                id={tabId(name)}
                                aria-controls={panelId(name)}
                                aria-selected={
                                    tab() === name ? 'true' : 'false'
                                }
                                tabindex={tab() === name ? 0 : -1}
                                onClick={() => setTab(name)}
                            >
                                {name === 'write' ? 'Write' : 'Preview'}
                            </button>
                        )}
                    </For>
                </div>
                <Show
                    when={
                        !props.readOnly &&
                        props.presets?.length &&
                        tab() === 'write'
                    }
                >
                    <div
                        class={'markdown-presets'}
                        role={'group'}
                        aria-label={'Insert a section heading'}
                    >
                        <For each={props.presets}>
                            {(title) => (
                                <button
                                    type={'button'}
                                    title={`Insert a "${title}" heading`}
                                    onClick={() => insert(title)}
                                >
                                    {title}
                                </button>
                            )}
                        </For>
                    </div>
                </Show>
            </div>

            <div
                id={panelId('write')}
                role={'tabpanel'}
                aria-labelledby={tabId('write')}
                class={'field'}
                hidden={tab() !== 'write'}
            >
                <textarea
                    ref={(el) => (textarea = el)}
                    id={props.id}
                    aria-label={props.legend}
                    aria-describedby={`${props.id}-size`}
                    aria-invalid={over() ? 'true' : undefined}
                    rows={12}
                    spellcheck={true}
                    placeholder={props.placeholder}
                    readonly={props.readOnly}
                    value={props.field.value()}
                    onInput={(e) => props.field.set(e.currentTarget.value)}
                />
                <Show when={!props.readOnly}>
                    <ResetButton
                        field={props.field}
                        for={props.id}
                        label={props.legend}
                    />
                </Show>
            </div>

            <div
                id={panelId('preview')}
                role={'tabpanel'}
                aria-labelledby={tabId('preview')}
                class={'markdown-preview'}
                hidden={tab() !== 'preview'}
            >
                <Show
                    when={preview()}
                    fallback={
                        <p class={'markdown-empty'}>Nothing to preview</p>
                    }
                >
                    {(html) => (
                        <div
                            class={'markdown-body'}
                            // oxlint-disable-next-line solid/no-innerhtml -- renderMarkdown escapes raw HTML and drops javascript: links, so its output is safe to insert
                            innerHTML={html()}
                        />
                    )}
                </Show>
            </div>

            <p
                id={`${props.id}-size`}
                class={'markdown-size'}
                data-over={over() ? '' : undefined}
            >
                {formatKb(bytes())} of {formatKb(props.maxBytes)}
            </p>
        </fieldset>
    );
}

function formatKb(bytes: number): string {
    const kb = bytes / 1024;
    return `${kb < 10 && kb % 1 !== 0 ? kb.toFixed(1) : Math.round(kb)} KB`;
}
