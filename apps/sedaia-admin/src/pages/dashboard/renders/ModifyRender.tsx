import { Title } from '@solidjs/meta';
import {
    revalidate,
    useNavigate,
    type RouteSectionProps,
} from '@solidjs/router';
import { createMemo, createSignal, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { createRequest, errorMessage } from '@sedaia/api/solid';
import { getRender, listRenders, listRenderTags, patchRender } from '~/api';
import TagPicker from '~/components/renders/tag-picker';

export default function ModifyRender(props: RouteSectionProps) {
    // Refetches when the id in the path changes; the route's preload has usually started it.
    // The route only matches /edit/:id, so the param is always there
    const render = createMemo(() => getRender(props.params.id!));
    const knownTags = createMemo(() => listRenderTags());
    // Starts from the loaded render's tags and resets when another render loads
    const [tags, setTags] = createSignal(() => render().tags);
    // A published render's date is part of its path (/<year>/renders/<slug>/), so it's fixed
    const published = () => render().publishDate !== null;
    // The text fields' values; each starts from the loaded render and resets when it reloads,
    // including the refetch after a save, so "modified" always means "differs from what's saved"
    const name = createEditable(() => render().displayName);
    const description = createEditable(() => render().description);
    const imageAlt = createEditable(() => render().imageAlt ?? '');
    // Whether the publish date field is in use; also resets when another render loads
    const [scheduled, setScheduled] = createSignal(() => published());

    const navigate = useNavigate();
    const save = createRequest(patchRender);
    const saveError = () => {
        const cause = save.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    /**
     * Saves the form to the render's row. "Save & Exit" then returns to the render list; "Save"
     * stays, and the refetched render carries the new `updatedAt` for the next save. A refused
     * save (such as someone else's change since this one loaded) stays on the form with its
     * message.
     *
     * @param e The submit event; its submitter says which button was used.
     */
    async function submitChanges(e: SubmitEvent) {
        e.preventDefault();
        const exit =
            (e.submitter as HTMLButtonElement | null)?.value === 'exit';
        const form = new FormData(e.currentTarget as HTMLFormElement);
        const text = (name: string) => String(form.get(name) ?? '');

        const saved = await save.run(props.params.id!, {
            updatedAt: text('updatedAt'),
            displayName: text('displayName'),
            description: text('description'),
            imageAlt: text('imageAlt'),
            tags: tags(),
            mature: form.has('mature'),
            hidden: form.has('hidden'),
        });
        if (!saved) return;

        revalidate([
            getRender.keyFor(saved.id),
            listRenders.key,
            listRenderTags.key,
        ]);
        if (exit) navigate('/dashboard/renders');
    }

    return (
        <article id={'modify-render'}>
            <Title>Edit {render().displayName} - Sedaia Admin</Title>

            <header class={'editor-header'}>
                <hgroup>
                    <p>Render Information</p>
                    <h1>{render().displayName}</h1>
                </hgroup>
                <button
                    type={'button'}
                    class={'button'}
                    popovertarget={'render-metadata'}
                >
                    See Hidden Metadata
                </button>
            </header>

            {/* A native popover: Escape or a click outside closes it, as does its Close button */}
            <dialog
                id={'render-metadata'}
                popover
                aria-labelledby={'render-metadata-title'}
            >
                <h2 id={'render-metadata-title'}>Hidden Metadata</h2>
                <dl class={'render-details'}>
                    <dt>Slug</dt>
                    <dd>
                        <code>{render().slug}</code>
                    </dd>
                    <dt>Image</dt>
                    <dd>
                        <code>
                            {(render().basePath ?? '') + render().originalImage}
                        </code>
                    </dd>
                    <dt>Size</dt>
                    <dd>
                        {render().imageWidth} × {render().imageHeight}
                    </dd>
                    <dt>Uploaded</dt>
                    <dd>{formatTime(render().uploadTimestamp)}</dd>
                    <dt>Last changed</dt>
                    <dd>{formatTime(render().updatedAt)}</dd>
                </dl>
                <button
                    type={'button'}
                    class={'button'}
                    popovertarget={'render-metadata'}
                    popovertargetaction={'hide'}
                >
                    Close
                </button>
            </dialog>

            <figure class={'render-preview'}>
                <figcaption>Render</figcaption>
                <img
                    src={`/creations${render().basePath}${render().originalImage}`}
                    alt={render().imageAlt ?? ''}
                    width={render().imageWidth}
                    height={render().imageHeight}
                />
            </figure>

            <form
                class={'render-form'}
                // Nothing here is personal data, so keep browser autofill out of it
                autocomplete={'off'}
                onSubmit={submitChanges}
            >
                {/* The version this form edits, so a save can't overwrite someone else's */}
                <input
                    type={'hidden'}
                    name={'updatedAt'}
                    value={render().updatedAt}
                />

                <div class={'form-panels'}>
                    <fieldset class={'details'}>
                        <legend>Details</legend>

                        <label for={'display-name'}>Name:</label>
                        <div class={'field'}>
                            <input
                                // Not "name", which password managers read as a person's name
                                name={'displayName'}
                                id={'display-name'}
                                type={'text'}
                                autocomplete={'off'}
                                // Proton Pass ignores autocomplete="off", but skips fields marked so
                                data-protonpass-ignore={'true'}
                                required
                                value={name.value()}
                                onInput={(e) => name.set(e.currentTarget.value)}
                            />
                            <ResetButton
                                field={name}
                                for={'display-name'}
                                label={'Name'}
                            />
                        </div>

                        <label for={'description'}>Description:</label>
                        <div class={'field'}>
                            <textarea
                                name={'description'}
                                id={'description'}
                                rows={3}
                                required
                                value={description.value()}
                                onInput={(e) =>
                                    description.set(e.currentTarget.value)
                                }
                                spellcheck={true}
                            />
                            <ResetButton
                                field={description}
                                for={'description'}
                                label={'Description'}
                            />
                        </div>

                        <label for={'image-alt'}>Image Alt:</label>
                        <div class={'field'}>
                            <input
                                name={'imageAlt'}
                                id={'image-alt'}
                                type={'text'}
                                // An empty alt falls back to the name
                                placeholder={render().displayName}
                                value={imageAlt.value()}
                                onInput={(e) =>
                                    imageAlt.set(e.currentTarget.value)
                                }
                            />
                            <ResetButton
                                field={imageAlt}
                                for={'image-alt'}
                                label={'Image Alt'}
                            />
                        </div>

                        <label for={'tags'}>Tags:</label>
                        <TagPicker
                            id={'tags'}
                            name={'tags'}
                            tags={tags()}
                            knownTags={knownTags()}
                            onChange={setTags}
                        />
                    </fieldset>

                    <fieldset class={'publishing'}>
                        <legend>Publishing</legend>

                        <label for={'mature'}>Mature</label>
                        <input
                            name={'mature'}
                            id={'mature'}
                            type={'checkbox'}
                            checked={render().mature}
                        />

                        <label for={'hidden'}>Hidden</label>
                        <input
                            name={'hidden'}
                            id={'hidden'}
                            type={'checkbox'}
                            checked={render().hidden}
                        />

                        <label for={'schedule-publish'} class={'schedule'}>
                            Schedule Publish
                        </label>
                        <input
                            id={'schedule-publish'}
                            type={'checkbox'}
                            checked={scheduled()}
                            disabled={published()}
                            onChange={(e) =>
                                setScheduled(e.currentTarget.checked)
                            }
                        />
                        <Show
                            when={!published()}
                            fallback={
                                <output
                                    class={'publish-date'}
                                    for={'schedule-publish'}
                                >
                                    {render().publishDate}
                                </output>
                            }
                        >
                            <input
                                name={'publishDate'}
                                id={'publish-date'}
                                class={'publish-date'}
                                type={'date'}
                                aria-label={'Publish date'}
                                disabled={!scheduled()}
                                value={render().publishDate ?? ''}
                            />
                        </Show>
                    </fieldset>
                </div>

                <Show when={saveError()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>

                <div class={'form-actions'}>
                    <button
                        type={'submit'}
                        class={'button'}
                        disabled={save.pending()}
                    >
                        Save
                    </button>
                    <button
                        type={'submit'}
                        class={'button'}
                        value={'exit'}
                        disabled={save.pending()}
                    >
                        Save & Exit
                    </button>
                    <a href={'/dashboard/renders'} class={'button cancel'}>
                        Cancel
                    </a>
                </div>
            </form>
        </article>
    );
}

/** A text field's value, tracked against the saved value it started from. */
interface Editable {
    value: () => string;
    set: (value: string) => void;
    modified: () => boolean;
    reset: () => void;
}

/**
 * Tracks a text field's value against its saved value.
 *
 * @param saved The saved value; the field resets to it whenever it changes.
 */
function createEditable(saved: () => string): Editable {
    const [value, setValue] = createSignal(saved);
    return {
        value,
        set: (next) => {
            setValue(next);
        },
        modified: () => value() !== saved(),
        reset: () => {
            setValue(saved());
        },
    };
}

/**
 * A button inside a text field that puts back its saved value; it shows only while the field
 * differs from it. Focus returns to the field, since the button disappears once used.
 */
function ResetButton(props: { field: Editable; for: string; label: string }) {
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

/** An ISO time as a local date and time, e.g. "Oct 6, 2026, 6:08 PM". */
function formatTime(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}
