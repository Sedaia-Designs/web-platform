import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js';
import { normalizeTag, suggestTags } from '~/lib/renders';

interface TagPickerProps {
    /** The text input's id, for a `<label for>`. */
    id: string;
    /** The form field name; each assigned tag is submitted as its own hidden input. */
    name: string;
    /** The tags assigned now. */
    tags: string[];
    /** Every tag the catalog already uses, offered as suggestions. */
    knownTags: string[];
    onChange: (tags: string[]) => void;
    /** Whether text that matches no known tag can be added as a new one. Defaults to true. */
    allowNew?: boolean;
    /** Shown while no tags are assigned. Defaults to "Add tags...". */
    placeholder?: string;
}

type TagOption = { tag: string; isNew: boolean };

/**
 * Assigns tags to a render. Typing suggests the catalog's existing tags, matched loosely, so a
 * tag can be reused without remembering its exact spelling; text that matches none can be added
 * as a new tag. A combobox: arrows move through the suggestions, Enter or a comma adds one,
 * Escape closes the list, and Backspace in an empty input removes the last tag.
 */
export default function TagPicker(props: TagPickerProps) {
    const listId = `tag-options-${createUniqueId()}`;
    const [query, setQuery] = createSignal('');
    const [open, setOpen] = createSignal(false);
    // The highlighted option, or -1 for none
    const [active, setActive] = createSignal(-1);
    // eslint-disable-next-line no-unassigned-vars
    let input: HTMLInputElement | undefined;

    const options = createMemo<TagOption[]>(() => {
        const suggestions = suggestTags(props.knownTags, props.tags, query());
        const typed = normalizeTag(query());
        const isNew =
            props.allowNew !== false &&
            typed !== '' &&
            !props.knownTags.includes(typed) &&
            !props.tags.includes(typed);
        return [
            ...suggestions.map((tag) => ({ tag, isNew: false })),
            ...(isNew ? [{ tag: typed, isNew: true }] : []),
        ];
    });

    const optionId = (index: number) => `${listId}-${index}`;
    const expanded = () => open() && options().length > 0;

    function add(tag: string) {
        if (!props.tags.includes(tag)) props.onChange([...props.tags, tag]);
        setQuery('');
        setActive(-1);
        input?.focus();
    }

    function remove(tag: string) {
        props.onChange(props.tags.filter((t) => t !== tag));
        input?.focus();
    }

    function move(step: number) {
        const count = options().length;
        if (count === 0) return;
        setOpen(true);
        setActive((index) => (index + step + count) % count);
    }

    function onKeyDown(e: KeyboardEvent) {
        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                move(1);
                break;
            case 'ArrowUp':
                e.preventDefault();
                move(-1);
                break;
            case 'Enter':
            case ',': {
                // Inside the render form, Enter would otherwise submit it
                e.preventDefault();
                const option = options()[active()];
                if (option) add(option.tag);
                break;
            }
            case 'Escape':
                if (expanded()) {
                    e.preventDefault();
                    setOpen(false);
                }
                break;
            case 'Backspace':
                if (query() === '' && props.tags.length > 0) {
                    remove(props.tags[props.tags.length - 1]!);
                }
                break;
        }
    }

    return (
        <div class={'tag-picker'}>
            <For each={props.tags}>
                {(tag) => (
                    <input type={'hidden'} name={props.name} value={tag} />
                )}
            </For>
            <div class={'tag-picker-field'} onClick={() => input?.focus()}>
                <For each={props.tags}>
                    {(tag) => (
                        <button
                            class={'tag-pill'}
                            type={'button'}
                            aria-label={`Remove the ${tag} tag`}
                            onClick={() => remove(tag)}
                        >
                            {tag} <span aria-hidden={'true'}>×</span>
                        </button>
                    )}
                </For>
                <input
                    ref={input}
                    id={props.id}
                    type={'text'}
                    role={'combobox'}
                    autocomplete={'off'}
                    spellcheck={'false'}
                    aria-autocomplete={'list'}
                    aria-controls={listId}
                    aria-expanded={expanded() ? 'true' : 'false'}
                    aria-activedescendant={
                        expanded() && active() >= 0
                            ? optionId(active())
                            : undefined
                    }
                    placeholder={
                        props.tags.length
                            ? ''
                            : (props.placeholder ?? 'Add tags...')
                    }
                    value={query()}
                    onInput={(e) => {
                        setQuery(e.currentTarget.value);
                        setOpen(true);
                        // Highlight the best match, so Enter takes it
                        setActive(e.currentTarget.value.trim() ? 0 : -1);
                    }}
                    onFocus={() => setOpen(true)}
                    onBlur={() => setOpen(false)}
                    onKeyDown={onKeyDown}
                />
            </div>
            <ul
                id={listId}
                role={'listbox'}
                aria-label={'Tag suggestions'}
                class={'tag-picker-options'}
                hidden={!expanded()}
            >
                <For each={options()}>
                    {(option, index) => (
                        <li
                            id={optionId(index())}
                            role={'option'}
                            aria-selected={
                                active() === index() ? 'true' : 'false'
                            }
                            class={{
                                active: active() === index(),
                                new: option.isNew,
                            }}
                            // Keep focus in the input, so the list doesn't close before the click
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => {
                                setActive(index());
                            }}
                            onClick={() => add(option.tag)}
                        >
                            <Show when={option.isNew} fallback={option.tag}>
                                Add new tag <strong>{option.tag}</strong>
                            </Show>
                        </li>
                    )}
                </For>
            </ul>
        </div>
    );
}
