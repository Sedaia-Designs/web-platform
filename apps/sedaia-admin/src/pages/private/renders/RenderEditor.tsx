import { Title } from '@solidjs/meta';
import {
    revalidate,
    useNavigate,
    type RouteSectionProps,
} from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createMemo, createSignal, Errored, Loading, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { createRequest, errorMessage } from '@sedaia/api/solid';
import {
    getRender,
    getRenderFiles,
    listRenders,
    listRenderTags,
    publishRender,
    RENDER_IMAGE_TYPES,
    renderImageUrl,
} from '~/api';
import ProgressBar from '~/components/shared/ProgressBar';
import TagPicker from '~/components/renders/editor/TagPicker';
import {
    publishDateProblem,
    VARIANT_NAMES,
    type VariantName,
} from '~/lib/renders';
import {
    createEditable,
    createImagePicker,
    createRegenerate,
    createRenderSave,
    type Editable,
} from '~/lib/renders/editor';
import { toggleDialog } from '~/lib/dialog';
import { localToday } from '~/lib/dates';
import { requestError } from '~/lib/request';
import { paths } from '~/router';
import RenderMetadataDialog from '~/components/renders/editor/RenderMetadataDialog';

/**
 * The render editor. /edit/:id edits that render; /create, which has no id, starts a new one with
 * the same layout. Until a render is published, its one image can be picked or dropped onto the
 * preview, changed, or reset. Picking it starts making its preview and thumbnail in the browser;
 * saving uploads all three, replacing what an earlier image left in staging. Every render needs a
 * preview and thumbnail, so a saved one, published or not, can have them made again from its saved
 * image, and the editor says when either is missing.
 */
export default function ModifyRender(props: RouteSectionProps) {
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
    // Whether the saved image failed to load, as for a render whose upload never finished
    const [savedImageMissing, setSavedImageMissing] = createSignal(() => {
        void props.render?.uploadTimestamp;
        return false;
    });
    // Whether the preview shows an image: a picked one, or the saved one when it loads
    const hasImage = () =>
        picker.image() !== undefined ||
        (props.render !== undefined && !savedImageMissing());
    let fileInput!: HTMLInputElement;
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
                mature: form.has('mature'),
                hidden: form.has('hidden'),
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
        <article id={'modify-render'}>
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

            {/* Until the render is published, a file dropped anywhere on the preview replaces its image */}
            <figure
                class={{ 'render-preview': true, dragging: picker.dragging() }}
                onDragEnter={picker.dragOver}
                onDragOver={picker.dragOver}
                onDragLeave={picker.dragLeave}
                onDrop={picker.drop}
            >
                <figcaption>Render</figcaption>
                <Show
                    when={picker.image()}
                    fallback={
                        <Show
                            when={!savedImageMissing() && props.render}
                            fallback={
                                <Show when={imageEditable()}>
                                    {/* Clicking it opens the file picker too */}
                                    <label for={'image'} class={'drop-zone'}>
                                        <span>
                                            {props.render === undefined
                                                ? 'Drop an image here, or click to choose one'
                                                : 'This render has no image yet. Drop one here, or click to choose one'}
                                        </span>
                                        <span class={'drop-types'}>
                                            AVIF, PNG, JPEG or WebP
                                        </span>
                                    </label>
                                </Show>
                            }
                        >
                            {(render) => (
                                <img
                                    src={renderImageUrl(render())}
                                    alt={render().imageAlt ?? ''}
                                    width={render().imageWidth}
                                    height={render().imageHeight}
                                    onError={() => setSavedImageMissing(true)}
                                />
                            )}
                        </Show>
                    }
                >
                    {(picked) => (
                        <img
                            src={picked().url}
                            alt={''}
                            width={picked().width}
                            height={picked().height}
                        />
                    )}
                </Show>

                <Show when={imageEditable()}>
                    <div class={'image-picker'}>
                        {/* The buttons and the drop zone open this; the preview takes drops */}
                        <input
                            ref={(el) => (fileInput = el)}
                            id={'image'}
                            type={'file'}
                            accept={RENDER_IMAGE_TYPES.join(',')}
                            hidden
                            // Holds still while a save is using the picked image
                            disabled={save.request.pending()}
                            onChange={(e) => {
                                const file = e.currentTarget.files?.[0];
                                // Cleared, so picking the same file again after a reset still
                                // counts as a change
                                e.currentTarget.value = '';
                                if (file !== undefined) void picker.pick(file);
                            }}
                        />
                        <button
                            type={'button'}
                            class={'button'}
                            disabled={save.request.pending()}
                            aria-describedby={'image-error'}
                            onClick={() => fileInput.click()}
                        >
                            {hasImage() ? 'Change Image' : 'Choose Image'}
                        </button>
                        <Show when={picker.image()}>
                            {(picked) => (
                                <>
                                    <button
                                        type={'button'}
                                        class={'button reset'}
                                        disabled={save.request.pending()}
                                        title={
                                            creating()
                                                ? undefined
                                                : 'Go back to the saved image'
                                        }
                                        onClick={() => picker.clear()}
                                    >
                                        <IconBundle name={'reset'} />
                                        {creating()
                                            ? 'Remove Image'
                                            : 'Reset Image'}
                                    </button>
                                    <span class={'image-size'}>
                                        {picked().width} × {picked().height}
                                    </span>
                                </>
                            )}
                        </Show>
                        <Show when={hasImage()}>
                            <span class={'drop-hint'}>
                                {picker.image() === undefined
                                    ? 'or drop one onto the preview'
                                    : 'Not saved yet'}
                            </span>
                        </Show>
                    </div>
                    <Show when={picker.image() && picker.variantProgress()}>
                        {(progress) => (
                            <ProgressBar
                                id={'variant-progress'}
                                progress={progress()}
                                active={!picker.variantsReady()}
                            />
                        )}
                    </Show>
                    <Show when={picker.error()}>
                        {(message) => (
                            <p
                                id={'image-error'}
                                class={'form-error'}
                                role={'alert'}
                            >
                                {message()}
                            </p>
                        )}
                    </Show>
                </Show>

                {/* A picked image makes its own preview and thumbnail, replacing these on save */}
                <Show when={picker.image() === undefined && props.render}>
                    {(render) => (
                        <>
                            <Errored
                                fallback={(cause) => (
                                    <p class={'form-error'} role={'alert'}>
                                        {errorMessage(cause())}
                                    </p>
                                )}
                            >
                                <Loading
                                    fallback={
                                        <p class={'variant-status'}>
                                            Checking the preview and thumbnail…
                                        </p>
                                    }
                                >
                                    <VariantStatus
                                        render={render()}
                                        busy={
                                            save.request.pending() ||
                                            regenerate.request.pending()
                                        }
                                        onRegenerate={() =>
                                            void regenerate.request.run(
                                                render(),
                                            )
                                        }
                                    />
                                </Loading>
                            </Errored>
                            <Show when={regenerate.progress()}>
                                {(progress) => (
                                    <ProgressBar
                                        id={'regenerate-progress'}
                                        progress={progress()}
                                        active={true}
                                    />
                                )}
                            </Show>
                            <Show when={regenerateError()}>
                                {(message) => (
                                    <p class={'form-error'} role={'alert'}>
                                        {message()}
                                    </p>
                                )}
                            </Show>
                        </>
                    )}
                </Show>

                <Show when={picker.dragging()}>
                    <div class={'drop-overlay'} aria-hidden={'true'}>
                        Drop to use this image
                    </div>
                </Show>
            </figure>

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
                                placeholder={
                                    props.render?.displayName ?? name.value()
                                }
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
                            checked={props.render?.mature ?? false}
                        />

                        <label for={'hidden'}>Hidden</label>
                        <input
                            name={'hidden'}
                            id={'hidden'}
                            type={'checkbox'}
                            checked={props.render?.hidden ?? false}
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
                                    {(props.render?.publishDate ?? '') >
                                    localToday()
                                        ? `Scheduled for ${props.render?.publishDate}`
                                        : `Published ${props.render?.publishDate}`}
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
                                disabled={!scheduled()}
                                value={publishDate()}
                                onInput={(e) =>
                                    setPublishDate(e.currentTarget.value)
                                }
                            />
                            <button
                                type={'button'}
                                class={'button publish'}
                                // A picked image isn't saved yet, so publishing would use the old one
                                disabled={
                                    creating() ||
                                    picker.image() !== undefined ||
                                    publish.pending()
                                }
                                aria-describedby={'publish-note'}
                                onClick={openPublish}
                            >
                                {scheduled() ? 'Schedule Publish' : 'Publish'}
                            </button>
                            <p id={'publish-note'} class={'publish-note'}>
                                {creating()
                                    ? 'Save the render first, then publish it.'
                                    : picker.image() !== undefined
                                      ? 'Save the new image first, then publish it.'
                                      : scheduled()
                                        ? 'Publishes on the chosen date.'
                                        : 'Publishes today.'}
                            </p>
                            <Show when={publishProblem()}>
                                {(message) => (
                                    <p
                                        class={'form-error publish-note'}
                                        role={'alert'}
                                    >
                                        {message()}
                                    </p>
                                )}
                            </Show>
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
                    <dialog
                        ref={(el) => (publishDialog = el)}
                        class={'session-dialog step-up-dialog'}
                        aria-labelledby={'publish-render-title'}
                    >
                        <h2 id={'publish-render-title'}>
                            {scheduled() ? 'Schedule' : 'Publish'}{' '}
                            {render().displayName}?
                        </h2>
                        <p>
                            {scheduled()
                                ? `It goes public on ${publishDate()}. Its files move to the CDN now.`
                                : 'It goes public today.'}{' '}
                            This publishes the saved render: save any changes in
                            the form first. Once published, its date and image
                            can't be changed here.
                        </p>
                        <p class={'step-up-error'} role={'alert'}>
                            {publishError()}
                        </p>
                        <div class={'step-up-actions'}>
                            <button
                                type={'button'}
                                onClick={() =>
                                    toggleDialog(publishDialog, false)
                                }
                            >
                                Cancel
                            </button>
                            <button
                                type={'button'}
                                disabled={publish.pending()}
                                onClick={confirmPublish}
                            >
                                {scheduled() ? 'Schedule' : 'Publish'}
                            </button>
                        </div>
                    </dialog>
                )}
            </Show>
        </article>
    );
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

/**
 * Whether the saved render has its preview and thumbnail, with a button that makes both again
 * from its saved image. It reads the render's files, so it waits under a `<Loading>` boundary.
 *
 * @param props.busy Whether a save or another regeneration is running, which disables the button.
 */
function VariantStatus(props: {
    render: RenderResponse;
    busy: boolean;
    onRegenerate: () => void;
}) {
    const files = createMemo(() => getRenderFiles(props.render.id));
    const missing = () =>
        VARIANT_NAMES.filter((name) => files()[name].stored === null);
    const imageMissing = () => files().image.stored === null;
    const deleted = () => props.render.deleteAfter !== null;
    const published = () => props.render.basePath !== null;

    return (
        <div class={'variant-status'}>
            <Show
                when={imageMissing()}
                fallback={
                    <Show when={missing().length > 0}>
                        <p class={'variant-warning'} role={'status'}>
                            {missingMessage(missing())}{' '}
                            {published()
                                ? 'The site shows them, so make them again.'
                                : "It can't be published without them."}
                        </p>
                    </Show>
                }
            >
                <p class={'variant-warning'} role={'status'}>
                    This render has no saved image, so its preview and thumbnail
                    can't be made.
                    {published() ? '' : ' Choose one above, then save.'}
                </p>
            </Show>
            <button
                type={'button'}
                class={'button regenerate'}
                disabled={props.busy || imageMissing() || deleted()}
                title={
                    deleted()
                        ? 'Restore the render before changing it'
                        : published()
                          ? 'Replaces the ones on the CDN; cached copies can show for a while'
                          : 'Makes them from the saved image'
                }
                onClick={() => props.onRegenerate()}
            >
                <IconBundle name={'reset'} />
                Regenerate Preview & Thumbnail
            </button>
        </div>
    );
}

/** "This render has no preview." or "…no preview or thumbnail.", for the variants missing. */
function missingMessage(missing: VariantName[]): string {
    return `This render has no ${missing.join(' or ')}.`;
}
