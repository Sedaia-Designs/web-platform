import { Title } from '@solidjs/meta';
import {
    revalidate,
    useNavigate,
    type RouteSectionProps,
} from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createMemo, createSignal, Show } from 'solid-js';
import { createRequest } from '@sedaia/api/solid';
import {
    getRender,
    getRenderFiles,
    listRenders,
    listRenderTags,
    publishRender,
} from '~/api';
import { publishDateProblem, sameTags } from '~/lib/renders';
import {
    createEditable,
    createImagePicker,
    createRegenerate,
    createRenderSave,
} from '~/lib/renders/editor';
import { toggleDialog } from '~/lib/dialog';
import { requestError } from '~/lib/request';
import { paths } from '~/router';
import ProgressBar from '~/components/shared/ProgressBar';
import DetailsFieldset from '~/components/renders/editor/DetailsFieldset';
import ImagePreview from '~/components/renders/editor/ImagePreview';
import PublishingFieldset from '~/components/renders/editor/PublishingFieldset';
import PublishConfirmDialog from '~/components/renders/editor/PublishConfirmDialog.tsx';
import RenderMetadataDialog from '~/components/renders/editor/RenderMetadataDialog';

/**
 * The render editor. /edit/:id edits that render; /create, which has no id, starts a new one with
 * the same layout. Until a render is published, its one image can be picked or dropped onto the
 * preview, changed, or reset. Picking it starts making its preview and thumbnail in the browser;
 * saving uploads all three, replacing what an earlier image left in staging. Every render needs a
 * preview and thumbnail, so a saved one, published or not, can have them made again from its saved
 * image, and the editor says when either is missing.
 */
export default function RenderEditorPage(props: RouteSectionProps) {
    return (
        <Show when={props.params.id} fallback={<RenderEditor />}>
            {(id) => <EditRender id={id()} />}
        </Show>
    );
}

/** The editor for one saved render, which it loads (the route's preload has usually started it). */
function EditRender(props: { id: string }) {
    // Refetches when the id in the path changes
    const render = createMemo(() => getRender(props.id));
    return <RenderEditor render={render()} />;
}

/**
 * The editor's layout and form.
 *
 * @param props.render The render being edited, or none for a new one.
 */
function RenderEditor(props: { render?: RenderResponse }) {
    const creating = () => props.render === undefined;
    const knownTags = createMemo(() => listRenderTags());
    // Starts from the loaded render's tags and resets when another render loads
    const [tags, setTags] = createSignal(() => props.render?.tags ?? []);
    // A published render's date is part of its path (/<year>/renders/<slug>/), so it's fixed
    const published = () => (props.render?.publishDate ?? null) !== null;
    // The text fields' values; each starts from the loaded render and resets when it reloads,
    // including the refetch after a save, so "modified" always means "differs from what's saved"
    const name = createEditable(() => props.render?.displayName);
    const description = createEditable(() => props.render?.description);
    const imageAlt = createEditable(() =>
        props.render === undefined ? undefined : (props.render.imageAlt ?? ''),
    );
    // The flags, which also reset when another render loads
    const [mature, setMature] = createSignal(
        () => props.render?.mature ?? false,
    );
    const [hidden, setHidden] = createSignal(
        () => props.render?.hidden ?? false,
    );
    // Whether the form differs from the saved render. Publishing sends only the saved render and
    // its refetch resets the form, so it waits until these are saved
    const unsaved = () => {
        const render = props.render;
        if (render === undefined) return false;
        return (
            name.modified() ||
            description.modified() ||
            imageAlt.modified() ||
            !sameTags(tags(), render.tags) ||
            mature() !== render.mature ||
            hidden() !== render.hidden
        );
    };
    // Whether the publishing date field is in use, and its date; both reset when another render
    // loads. Neither is part of a save: only the Publish button publishes
    const [scheduled, setScheduled] = createSignal(() => published());
    const [publishDate, setPublishDate] = createSignal(
        () => props.render?.publishDate ?? '',
    );
    let publishDialog!: HTMLDialogElement;
    const publish = createRequest(publishRender);
    const publishError = requestError(publish);
    // Checked before the confirmation opens; the API checks the date against its own today too
    const [publishProblem, setPublishProblem] = createSignal<string>();

    // The image can change until the render is published
    const imageEditable = () => !published();
    // Picking or dropping an image, held still while a save is using it
    const picker = createImagePicker({
        render: () => props.render,
        enabled: () => imageEditable() && !save.request.pending(),
    });
    const save = createRenderSave({ render: () => props.render, picker });
    const saveError = requestError(save.request);
    // Making the saved image's preview and thumbnail again, then uploading them
    const regenerate = createRegenerate();
    const regenerateError = requestError(regenerate.request);

    const navigate = useNavigate();

    /**
     * Saves the form. "Save & Exit" then returns to the render list; "Save" stays, and the
     * refetched render carries the new `updatedAt` for the next save. A new render's "Save"
     * moves on to its edit page. A refused save (such as someone else's change since this one
     * loaded) stays on the form with its message.
     *
     * @param e The submit event; its submitter says which button was used.
     */
    async function submitChanges(e: SubmitEvent) {
        e.preventDefault();
        const exit =
            (e.submitter as HTMLButtonElement | null)?.value === 'exit';
        const form = new FormData(e.currentTarget as HTMLFormElement);
        const text = (name: string) => String(form.get(name) ?? '');
        const wasCreating = creating();

        const saved = await save.request.run(
            {
                displayName: text('displayName'),
                description: text('description'),
                imageAlt: text('imageAlt'),
                tags: tags(),
                mature: mature(),
                hidden: hidden(),
            },
            text('updatedAt'),
        );
        if (!saved) return;

        revalidate([
            getRender.keyFor(saved.id),
            getRenderFiles.keyFor(saved.id),
            listRenders.key,
            listRenderTags.key,
        ]);
        if (exit) navigate(paths.dashboard.renders());
        else if (wasCreating) {
            navigate(paths.dashboard.renders.edit(saved.id)(), {
                replace: true,
            });
        }
    }

    /**
     * Opens the publishing confirmation, once the schedule makes sense: a scheduled publishing needs a
     * date on or after today.
     */
    function openPublish() {
        const problem = publishDateProblem(scheduled(), publishDate());
        setPublishProblem(problem);
        if (problem === undefined) toggleDialog(publishDialog, true);
    }

    /** Publishes the saved render, today or on the scheduled date, then shows it as published. */
    async function confirmPublish() {
        const render = props.render;
        if (render === undefined) return;
        const done = await publish.run(render.id, {
            updatedAt: render.updatedAt,
            publishDate: scheduled() ? publishDate() : null,
        });
        if (!done) return;

        toggleDialog(publishDialog, false);
        // Its files moved to the CDN
        revalidate([
            getRender.keyFor(done.id),
            getRenderFiles.keyFor(done.id),
            listRenders.key,
        ]);
    }

    return (
        <article id={'render-editor'}>
            <Title>
                {`${props.render === undefined ? 'New Render' : `Edit ${props.render.displayName}`} - Sedaia Admin`}
            </Title>

            <header class={'editor-header'}>
                <hgroup>
                    <p>Render Information</p>
                    <h1>{props.render?.displayName ?? 'New Render'}</h1>
                </hgroup>
                <Show when={props.render}>
                    <button
                        type={'button'}
                        class={'button'}
                        popovertarget={'render-metadata'}
                    >
                        See Hidden Metadata
                    </button>
                </Show>
            </header>

            <RenderMetadataDialog render={props.render} />

            <ImagePreview
                render={props.render}
                picker={picker}
                imageEditable={imageEditable()}
                saving={save.request.pending()}
                regenerate={regenerate}
                regenerateError={regenerateError()}
            />

            <form
                id={'render-form'}
                class={'render-form'}
                // Nothing here is personal data, so keep browser autofill out of it
                autocomplete={'off'}
                onSubmit={submitChanges}
            >
                {/* The version this form edits, so a save can't overwrite someone else's */}
                <Show when={props.render}>
                    {(render) => (
                        <input
                            type={'hidden'}
                            name={'updatedAt'}
                            value={render().updatedAt}
                        />
                    )}
                </Show>

                <div class={'form-panels'}>
                    <DetailsFieldset
                        name={name}
                        description={description}
                        imageAlt={imageAlt}
                        altPlaceholder={
                            props.render?.displayName ?? name.value()
                        }
                        tags={tags()}
                        knownTags={knownTags()}
                        onTagsChange={setTags}
                    />

                    <PublishingFieldset
                        render={props.render}
                        mature={mature()}
                        onMatureChange={setMature}
                        hidden={hidden()}
                        onHiddenChange={setHidden}
                        scheduled={scheduled()}
                        onScheduledChange={setScheduled}
                        publishDate={publishDate()}
                        onPublishDateChange={setPublishDate}
                        imagePicked={picker.image() !== undefined}
                        unsaved={unsaved()}
                        pending={publish.pending()}
                        problem={publishProblem()}
                        onPublish={openPublish}
                    />
                </div>

                <Show when={saveError()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>

                <Show when={save.uploadProgress()}>
                    {(progress) => (
                        <ProgressBar
                            id={'upload-progress'}
                            progress={progress()}
                            active={true}
                        />
                    )}
                </Show>

                <div class={'form-actions'}>
                    <button
                        type={'submit'}
                        class={'button'}
                        disabled={save.request.pending()}
                    >
                        Save
                    </button>
                    <button
                        type={'submit'}
                        class={'button'}
                        value={'exit'}
                        disabled={save.request.pending()}
                    >
                        Save & Exit
                    </button>
                    <a
                        href={String(paths.dashboard.renders())}
                        class={'button cancel'}
                    >
                        Cancel
                    </a>
                </div>
            </form>

            <Show when={props.render}>
                {(render) => (
                    <PublishConfirmDialog
                        render={render()}
                        dialogRef={(el) => (publishDialog = el)}
                        scheduled={scheduled()}
                        publishDate={publishDate()}
                        pending={publish.pending()}
                        error={publishError()}
                        onCancel={() => toggleDialog(publishDialog, false)}
                        onConfirm={confirmPublish}
                    />
                )}
            </Show>
        </article>
    );
}
