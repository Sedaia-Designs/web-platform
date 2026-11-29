import { Title } from '@solidjs/meta';
import {
    revalidate,
    useNavigate,
    type RouteSectionProps,
} from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createMemo, createSignal, onSettled, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { createRequest, errorMessage } from '@sedaia/api/solid';
import {
    createRender,
    getRender,
    listRenders,
    listRenderTags,
    patchRender,
    publishRender,
    RENDER_IMAGE_TYPES,
    renderImageUrl,
    uploadRenderImage,
    uploadRenderVariant,
    type RenderCreate,
    type RenderEdit,
    type UploadProgress,
} from '~/api';
import ProgressBar from '~/components/progress-bar';
import TagPicker from '~/components/renders/tag-picker';
import {
    makeVariants,
    type Progress,
    type VariantJob,
} from '~/images/make-variants';
import { VARIANT_NAMES } from '~/images/variants';
import { toggleDialog } from '~/dialog';

/**
 * The render editor. /edit/:id edits that render; /create, which has no id, starts a new one with
 * the same layout, plus a picker for its one image. Picking it starts making its preview and
 * thumbnail in the browser; saving uploads all three.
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

/** The fields the form sends whether it creates or edits a render. */
type RenderFields = Omit<RenderEdit, 'updatedAt'>;

/** The image picked for a new render, with its size and a URL to preview it. */
interface PickedImage {
    file: File;
    contentType: RenderCreate['image']['contentType'];
    width: number;
    height: number;
    url: string;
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
    const publishError = () => {
        const cause = publish.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };
    // Checked before the confirmation opens; the API checks the date against its own today too
    const [publishProblem, setPublishProblem] = createSignal<string>();

    // A new render's image, picked here and uploaded once the render is saved
    const [image, setImage] = createSignal<PickedImage>();
    const [imageError, setImageError] = createSignal<string>();
    // The render a save made before its image failed to upload: saving again updates it and
    // retries the upload, rather than adding a second render
    const [created, setCreated] = createSignal<RenderResponse>();
    let previewUrl: string | undefined;
    // Making the picked image's preview and thumbnail, from the pick until they're ready
    let variantJob: VariantJob | undefined;
    const [variantProgress, setVariantProgress] = createSignal<Progress>();
    const [variantsReady, setVariantsReady] = createSignal(false);
    // Sending a new render's files, while a save does
    const [uploadProgress, setUploadProgress] = createSignal<Progress>();
    onSettled(() => () => {
        if (previewUrl !== undefined) URL.revokeObjectURL(previewUrl);
        variantJob?.cancel();
    });

    const navigate = useNavigate();
    const save = createRequest(saveRender);
    const saveError = () => {
        const cause = save.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    /**
     * Reads the picked file's size, shows it in the preview, and starts making its preview and
     * thumbnail. A type renders can't have, or a file the browser can't decode, is refused with
     * a message.
     */
    async function pickImage(e: Event & { currentTarget: HTMLInputElement }) {
        const input = e.currentTarget;
        const file = input.files?.[0];
        setImageError(undefined);
        if (file === undefined) return;

        const contentType = RENDER_IMAGE_TYPES.find(
            (type) => type === file.type,
        );
        if (contentType === undefined) {
            refuseImage(input, 'Choose an AVIF, PNG, JPEG or WebP image.');
            return;
        }

        let size: { width: number; height: number };
        try {
            const bitmap = await createImageBitmap(file);
            size = { width: bitmap.width, height: bitmap.height };
            bitmap.close();
        } catch {
            refuseImage(input, "This image couldn't be read.");
            return;
        }

        if (previewUrl !== undefined) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(file);
        setImage({ file, contentType, ...size, url: previewUrl });

        variantJob?.cancel();
        setVariantsReady(false);
        setVariantProgress({ label: 'Starting', fraction: 0 });
        const job = makeVariants(file, setVariantProgress);
        variantJob = job;
        job.result.then(
            () => {
                if (variantJob === job) setVariantsReady(true);
            },
            (cause: unknown) => {
                if (variantJob === job) refuseImage(input, errorMessage(cause));
            },
        );
    }

    /** Clears a refused pick, so the form can't be sent with it. */
    function refuseImage(input: HTMLInputElement, message: string) {
        input.value = '';
        setImage(undefined);
        setImageError(message);
        variantJob?.cancel();
        variantJob = undefined;
        setVariantProgress(undefined);
        setVariantsReady(false);
    }

    /**
     * Saves the form: to the render's row when editing; when creating, as a new render, then
     * uploads its image. Answers the saved render.
     */
    async function saveRender(
        fields: RenderFields,
        updatedAt: string,
    ): Promise<RenderResponse> {
        const editing = props.render;
        if (editing !== undefined) {
            return patchRender(editing.id, { ...fields, updatedAt });
        }

        const picked = image();
        const job = variantJob;
        if (picked === undefined || job === undefined) {
            throw new Error('Choose an image first.');
        }
        // Waited for before anything is saved, so a render isn't added without them
        const variants = await job.result;

        let render = created();
        if (render === undefined) {
            render = await createRender({
                ...fields,
                image: {
                    contentType: picked.contentType,
                    width: picked.width,
                    height: picked.height,
                },
            });
        } else {
            // The render was named and sized for the first image picked
            if (
                !render.originalImage.endsWith(
                    extensionOf(picked.contentType),
                ) ||
                render.imageWidth !== picked.width ||
                render.imageHeight !== picked.height
            ) {
                throw new Error(
                    'This render was saved for an image of another type or size. Choose that image again, or delete the render from the list and start over.',
                );
            }
            render = await patchRender(render.id, {
                ...fields,
                updatedAt: render.updatedAt,
            });
        }
        setCreated(render);

        const id = render.id;
        const uploads: {
            label: string;
            file: Blob;
            send: (onProgress: UploadProgress) => Promise<void>;
        }[] = [
            {
                label: 'Uploading the image',
                file: picked.file,
                send: (onProgress) =>
                    uploadRenderImage(id, picked.file, onProgress),
            },
            ...VARIANT_NAMES.map((name) => ({
                label: `Uploading the ${name}`,
                file: variants[name],
                send: (onProgress: UploadProgress) =>
                    uploadRenderVariant(id, name, variants[name], onProgress),
            })),
        ];
        // One bar for all three, filled by bytes sent
        const total = uploads.reduce(
            (sum, upload) => sum + upload.file.size,
            0,
        );
        let sent = 0;
        try {
            for (const upload of uploads) {
                setUploadProgress({
                    label: upload.label,
                    fraction: sent / total,
                });
                await upload.send((bytes) =>
                    setUploadProgress({
                        label: upload.label,
                        fraction: (sent + bytes) / total,
                    }),
                );
                sent += upload.file.size;
            }
        } catch (cause) {
            throw new Error(
                `The render was saved, but its images didn't upload: ${errorMessage(cause)} Save again to retry the upload.`,
                { cause },
            );
        } finally {
            setUploadProgress(undefined);
        }
        return render;
    }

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

        const saved = await save.run(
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
            listRenders.key,
            listRenderTags.key,
        ]);
        if (exit) navigate('/dashboard/renders');
        else if (wasCreating) {
            navigate(
                `/dashboard/renders/edit/${encodeURIComponent(saved.id)}`,
                {
                    replace: true,
                },
            );
        }
    }

    /**
     * Opens the publishing confirmation, once the schedule makes sense: a scheduled publishing needs a
     * date on or after today.
     */
    function openPublish() {
        setPublishProblem(undefined);
        if (scheduled()) {
            const date = publishDate();
            if (date === '') {
                setPublishProblem('Choose a date to schedule the publish for.');
                return;
            }
            if (date < localToday()) {
                setPublishProblem(
                    "A scheduled publish date can't be in the past.",
                );
                return;
            }
        }
        toggleDialog(publishDialog, true);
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
        revalidate([getRender.keyFor(done.id), listRenders.key]);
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

            <Show when={props.render}>
                {(render) => (
                    // A native popover: Escape or a click outside closes it, as does its Close
                    // button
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
                                    {(render().basePath ?? '') +
                                        render().originalImage}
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
                )}
            </Show>

            <figure class={'render-preview'}>
                <figcaption>Render</figcaption>
                <Show
                    when={props.render}
                    fallback={
                        <>
                            <Show when={image()}>
                                {(picked) => (
                                    <img
                                        src={picked().url}
                                        alt={''}
                                        width={picked().width}
                                        height={picked().height}
                                    />
                                )}
                            </Show>
                            <div class={'image-picker'}>
                                <label for={'image'}>Image:</label>
                                {/* A render's one image. The preview sits above the form, so the input joins it by id */}
                                <input
                                    form={'render-form'}
                                    name={'image'}
                                    id={'image'}
                                    type={'file'}
                                    accept={RENDER_IMAGE_TYPES.join(',')}
                                    required
                                    // Holds still while a save is using the picked image
                                    disabled={save.pending()}
                                    aria-describedby={'image-error'}
                                    onChange={pickImage}
                                />
                                <Show when={image()}>
                                    {(picked) => (
                                        <span class={'image-size'}>
                                            {picked().width} × {picked().height}
                                        </span>
                                    )}
                                </Show>
                            </div>
                            <Show when={variantProgress()}>
                                {(progress) => (
                                    <ProgressBar
                                        id={'variant-progress'}
                                        progress={progress()}
                                        active={!variantsReady()}
                                    />
                                )}
                            </Show>
                            <Show when={imageError()}>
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
                        </>
                    }
                >
                    {(render) => (
                        <img
                            src={renderImageUrl(render())}
                            alt={render().imageAlt ?? ''}
                            width={render().imageWidth}
                            height={render().imageHeight}
                        />
                    )}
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
                                disabled={creating() || publish.pending()}
                                aria-describedby={'publish-note'}
                                onClick={openPublish}
                            >
                                {scheduled() ? 'Schedule Publish' : 'Publish'}
                            </button>
                            <p id={'publish-note'} class={'publish-note'}>
                                {creating()
                                    ? 'Save the render first, then publish it.'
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

                <Show when={uploadProgress()}>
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
 * @param saved The saved value; the field resets to it whenever it changes. `undefined` while
 *     nothing is saved yet, as in a new render: the field starts empty and has nothing to reset to.
 */
function createEditable(saved: () => string | undefined): Editable {
    const [value, setValue] = createSignal(() => saved() ?? '');
    return {
        value,
        set: (next) => {
            setValue(next);
        },
        modified: () => {
            const current = saved();
            return current !== undefined && value() !== current;
        },
        reset: () => {
            setValue(saved() ?? '');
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

/** The extension the API saves an image type as, with its dot. */
function extensionOf(
    contentType: RenderCreate['image']['contentType'],
): string {
    return contentType === 'image/jpeg' ? '.jpg' : `.${contentType.slice(6)}`;
}

/** Today's date where the browser is, as YYYY-MM-DD, like a date input's value. */
function localToday(): string {
    return new Date().toLocaleDateString('en-CA');
}

/** An ISO time as a local date and time, e.g. "Oct 6, 2026, 6:08 PM". */
function formatTime(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}
