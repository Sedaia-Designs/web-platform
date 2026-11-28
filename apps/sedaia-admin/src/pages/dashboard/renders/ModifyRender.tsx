import { Title } from '@solidjs/meta';
import {
    revalidate,
    useNavigate,
    type RouteSectionProps,
} from '@solidjs/router';
import { createMemo, createSignal, Show } from 'solid-js';
import { createRequest, errorMessage } from '@sedaia/api/solid';
import { Anchor } from '@sedaia/ui/solid';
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
            displayName: text('name'),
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

            <form class={'render-form'} onSubmit={submitChanges}>
                {/* The version this form edits, so a save can't overwrite someone else's */}
                <input
                    type={'hidden'}
                    name={'updatedAt'}
                    value={render().updatedAt}
                />

                <fieldset>
                    <legend>Details</legend>

                    <label for={'name'}>Name:</label>
                    <input
                        name={'name'}
                        id={'name'}
                        type={'text'}
                        required
                        value={render().displayName}
                    />

                    <label for={'description'}>Description:</label>
                    <textarea
                        name={'description'}
                        id={'description'}
                        rows={5}
                        required
                        value={render().description}
                        spellcheck={true}
                    />

                    <label for={'image-alt'}>Image Alt:</label>
                    <input
                        name={'imageAlt'}
                        id={'image-alt'}
                        type={'text'}
                        // An empty alt falls back to the name
                        placeholder={render().displayName}
                        value={render().imageAlt ?? ''}
                    />

                    <label for={'tags'}>Tags:</label>
                    <TagPicker
                        id={'tags'}
                        name={'tags'}
                        tags={tags()}
                        knownTags={knownTags()}
                        onChange={setTags}
                    />
                </fieldset>

                <fieldset>
                    <legend>Publishing</legend>

                    <label for={'publish-date'}>Publish Date:</label>
                    <Show
                        when={!published()}
                        fallback={
                            <output id={'publish-date'}>
                                {render().publishDate}
                            </output>
                        }
                    >
                        <input
                            name={'publishDate'}
                            id={'publish-date'}
                            type={'date'}
                            value={render().publishDate ?? ''}
                        />
                    </Show>

                    <label for={'mature'}>Mature:</label>
                    <input
                        name={'mature'}
                        id={'mature'}
                        type={'checkbox'}
                        checked={render().mature}
                    />

                    <label for={'hidden'}>Hidden:</label>
                    <input
                        name={'hidden'}
                        id={'hidden'}
                        type={'checkbox'}
                        checked={render().hidden}
                    />
                </fieldset>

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
                    <Anchor href={'/dashboard/renders'}>Cancel</Anchor>
                </div>
            </form>
        </article>
    );
}

/** An ISO time as a local date and time, e.g. "Oct 6, 2026, 6:08 PM". */
function formatTime(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}
