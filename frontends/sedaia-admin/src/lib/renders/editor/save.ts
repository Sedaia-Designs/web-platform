import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { errorMessage } from '@sedaia/api';
import { createRequest } from '@sedaia/api/solid';
import { createSignal } from 'solid-js';
import {
    changeRenderImage,
    createRender,
    patchRender,
    uploadRenderImage,
    type RenderCreate,
} from '~/api';
import type { PickedImage, RenderFields } from '~/types';
import type { Progress } from '../variants';
import { sendFiles, variantUploads } from './files';
import type { ImagePicker } from './image-picker';

/** A picked image's type and size, as the API takes them. */
export function imageInfo(picked: PickedImage): RenderCreate['image'] {
    return {
        contentType: picked.contentType,
        width: picked.width,
        height: picked.height,
    };
}

export interface RenderSaveOptions {
    /** The loaded render, or none for a new one. */
    render: () => RenderResponse | undefined;
    picker: ImagePicker;
}

/**
 * Saving the render editor's form: as a new render, or to the render's row. A picked image then
 * replaces the render's: its type and size are saved, the files the old image left are deleted,
 * and the image, preview and thumbnail are uploaded. The request answers the saved render.
 */
export function createRenderSave(options: RenderSaveOptions) {
    // The render as a save last left it, when that save failed partway: saving again carries on
    // from it (its `updatedAt`, and for a new render, its id) rather than adding a second render.
    // It clears once a save is refetched
    const [created, setCreated] = createSignal<RenderResponse | undefined>(
        () => {
            void options.render()?.updatedAt;
            return undefined;
        },
    );
    // Sending the render's files, while a save does
    const [uploadProgress, setUploadProgress] = createSignal<Progress>();

    async function save(
        fields: RenderFields,
        updatedAt: string,
    ): Promise<RenderResponse> {
        const picked = options.picker.image();
        const pending = options.picker.variants();
        const saved = created() ?? options.render();
        if (
            saved === undefined &&
            (picked === undefined || pending === undefined)
        ) {
            throw new Error('Choose an image first.');
        }
        // Waited for before anything is saved, so the image doesn't change without them
        const variants = picked === undefined ? undefined : await pending!;

        let render: RenderResponse;
        if (saved === undefined) {
            render = await createRender({
                ...fields,
                image: imageInfo(picked!),
            });
        } else {
            render = await patchRender(saved.id, {
                ...fields,
                updatedAt: created()?.updatedAt ?? updatedAt,
            });
            setCreated(render);
            if (picked !== undefined) {
                render = await changeRenderImage(render.id, {
                    updatedAt: render.updatedAt,
                    image: imageInfo(picked),
                });
            }
        }
        setCreated(render);
        if (picked === undefined || variants === undefined) return render;

        const id = render.id;
        try {
            await sendFiles(
                [
                    {
                        label: 'Uploading the image',
                        file: picked.file,
                        send: (onProgress) =>
                            uploadRenderImage(id, picked.file, onProgress),
                    },
                    ...variantUploads(id, variants),
                ],
                setUploadProgress,
            );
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

    return { request: createRequest(save), uploadProgress };
}

export type RenderSave = ReturnType<typeof createRenderSave>;
