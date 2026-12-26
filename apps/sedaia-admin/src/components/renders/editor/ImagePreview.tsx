import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createSignal, Errored, Loading, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { errorMessage } from '@sedaia/api';
import { RENDER_IMAGE_TYPES, renderImageUrl } from '~/api';
import type { ImagePicker, Regenerate } from '~/lib/renders/editor';
import ProgressBar from '~/components/shared/ProgressBar';
import VariantStatus from '~/components/renders/editor/VariantStatus';

/**
 * The editor's preview of the render's image: the picked one, or the saved one. Until the render
 * is published, it takes a dropped file and has buttons to choose, change or reset the image. For
 * a saved render it shows whether its preview and thumbnail exist, and can make them again.
 */
export default function ImagePreview(props: {
    /** The render being edited, or none for a new one. */
    render: RenderResponse | undefined;
    picker: ImagePicker;
    /** Whether the image can change, which it can until the render is published. */
    imageEditable: boolean;
    /** Whether a save is running, which holds the picked image still. */
    saving: boolean;
    regenerate: Regenerate;
    regenerateError: string | undefined;
    /** Whether the account may only read renders, so nothing can be regenerated. */
    readOnly?: boolean;
}) {
    const creating = () => props.render === undefined;
    // Whether the saved image failed to load, as for a render whose upload never finished
    const [savedImageMissing, setSavedImageMissing] = createSignal(() => {
        void props.render?.uploadTimestamp;
        return false;
    });
    // Whether the preview shows an image: a picked one, or the saved one when it loads
    const hasImage = () =>
        props.picker.image() !== undefined ||
        (props.render !== undefined && !savedImageMissing());
    let fileInput!: HTMLInputElement;

    // Whether the saved render has its preview and thumbnail, with the button that makes them again
    const variantStatus = (render: RenderResponse) => (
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
                    render={render}
                    busy={props.saving || props.regenerate.request.pending()}
                    readOnly={props.readOnly}
                    onRegenerate={() =>
                        void props.regenerate.request.run(render)
                    }
                />
            </Loading>
        </Errored>
    );

    // Until the render is published, a file dropped anywhere on the preview replaces its image
    return (
        <figure
            class={{
                'render-preview': true,
                dragging: props.picker.dragging(),
            }}
            onDragEnter={(e) => props.picker.dragOver(e)}
            onDragOver={(e) => props.picker.dragOver(e)}
            onDragLeave={(e) => props.picker.dragLeave(e)}
            onDrop={(e) => props.picker.drop(e)}
        >
            <figcaption>Render</figcaption>
            <Show
                when={props.picker.image()}
                fallback={
                    <Show
                        when={!savedImageMissing() && props.render}
                        fallback={
                            <Show when={props.imageEditable}>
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
                                    <Show when={creating()}>
                                        <span class={'drop-types'}>
                                            A new render needs an image before
                                            it can be saved
                                        </span>
                                    </Show>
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

            <Show when={props.imageEditable}>
                <div class={'image-picker'}>
                    {/* The buttons and the drop zone open this; the preview takes drops */}
                    <input
                        ref={(el) => (fileInput = el)}
                        id={'image'}
                        type={'file'}
                        accept={RENDER_IMAGE_TYPES.join(',')}
                        hidden
                        // Holds still while a save is using the picked image
                        disabled={props.saving}
                        onChange={(e) => {
                            const file = e.currentTarget.files?.[0];
                            // Cleared, so picking the same file again after a reset still
                            // counts as a change
                            e.currentTarget.value = '';
                            if (file !== undefined)
                                void props.picker.pick(file);
                        }}
                    />
                    <button
                        type={'button'}
                        class={'button'}
                        disabled={props.saving}
                        aria-describedby={'image-error'}
                        onClick={() => fileInput.click()}
                    >
                        {hasImage() ? 'Change Image' : 'Choose Image'}
                    </button>
                    <Show when={props.picker.image()}>
                        {(picked) => (
                            <>
                                <button
                                    type={'button'}
                                    class={'button reset'}
                                    disabled={props.saving}
                                    title={
                                        creating()
                                            ? undefined
                                            : 'Go back to the saved image'
                                    }
                                    onClick={() => props.picker.clear()}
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
                            {props.picker.image() === undefined
                                ? 'or drop one onto the preview'
                                : 'Not saved yet'}
                        </span>
                    </Show>
                    {/* Until it's published, the regenerate button shares this row */}
                    <Show
                        when={
                            props.picker.image() === undefined && props.render
                        }
                    >
                        {(render) => variantStatus(render())}
                    </Show>
                </div>
                <Show
                    when={
                        props.picker.image() && props.picker.variantProgress()
                    }
                >
                    {(progress) => (
                        <ProgressBar
                            id={'variant-progress'}
                            progress={progress()}
                            active={!props.picker.variantsReady()}
                        />
                    )}
                </Show>
                <Show when={props.picker.error()}>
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
            <Show when={props.picker.image() === undefined && props.render}>
                {(render) => (
                    <>
                        <Show when={!props.imageEditable}>
                            {variantStatus(render())}
                        </Show>
                        <Show when={props.regenerate.progress()}>
                            {(progress) => (
                                <ProgressBar
                                    id={'regenerate-progress'}
                                    progress={progress()}
                                    active={true}
                                />
                            )}
                        </Show>
                        <Show when={props.regenerateError}>
                            {(message) => (
                                <p class={'form-error'} role={'alert'}>
                                    {message()}
                                </p>
                            )}
                        </Show>
                    </>
                )}
            </Show>

            <Show when={props.picker.dragging()}>
                <div class={'drop-overlay'} aria-hidden={'true'}>
                    Drop to use this image
                </div>
            </Show>
        </figure>
    );
}
