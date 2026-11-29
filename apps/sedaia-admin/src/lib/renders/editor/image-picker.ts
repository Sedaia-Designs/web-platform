import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { errorMessage } from '@sedaia/api/solid';
import { createSignal, onSettled, type Accessor } from 'solid-js';
import { RENDER_IMAGE_TYPES } from '~/api';
import type { PickedImage } from '~/types';
import {
    makeVariants as makeVariantsInWorker,
    type Progress,
    type RenderVariants,
    type VariantJob,
} from '../variants';

export interface ImagePickerOptions {
    /** The loaded render; the picked image clears when its image changes, as after a save. */
    render: () => RenderResponse | undefined;
    /** Whether the preview takes dropped files. */
    enabled: () => boolean;
    /** Reads an image's size; defaults to decoding it with `createImageBitmap`. */
    decode?: (file: File) => Promise<{ width: number; height: number }>;
    /** Starts making the preview and thumbnail; defaults to the worker in `lib/renders/variants`. */
    makeVariants?: (
        file: File,
        onProgress: (progress: Progress) => void,
    ) => VariantJob;
}

export interface ImagePicker {
    /** The picked image, until it's saved, cleared or replaced. */
    image: Accessor<PickedImage | undefined>;
    /** Why the last pick or drop was refused, or why its variants failed. */
    error: Accessor<string | undefined>;
    /** Whether a file is being dragged over the preview. */
    dragging: Accessor<boolean>;
    variantProgress: Accessor<Progress | undefined>;
    variantsReady: Accessor<boolean>;
    /** The picked image's preview and thumbnail, which saving waits for. */
    variants: () => Promise<RenderVariants> | undefined;
    /**
     * Reads a file's size, shows it in the preview, and starts making its preview and thumbnail.
     * A type renders can't have, or a file the browser can't decode, is refused with a message,
     * keeping the image there was.
     */
    pick: (file: File) => Promise<void>;
    /** Drops the picked image, putting back the saved one, or none for a new render. */
    clear: () => void;
    dragOver: (e: DragEvent) => void;
    dragLeave: (e: DragEvent & { currentTarget: HTMLElement }) => void;
    drop: (e: DragEvent) => void;
}

async function decodeWithBitmap(
    file: File,
): Promise<{ width: number; height: number }> {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
}

/**
 * The render editor's image: picking or dropping one, previewing it, and making its preview and
 * thumbnail in the background until a save uploads them.
 */
export function createImagePicker(options: ImagePickerOptions): ImagePicker {
    const decode = options.decode ?? decodeWithBitmap;
    const makeVariants = options.makeVariants ?? makeVariantsInWorker;

    const [image, setImage] = createSignal<PickedImage | undefined>(() => {
        void options.render()?.uploadTimestamp;
        return undefined;
    });
    const [error, setError] = createSignal<string>();
    const [dragging, setDragging] = createSignal(false);
    let previewUrl: string | undefined;
    // Counts picks, so a slow one that a later pick replaced is dropped
    let picks = 0;
    // Making the picked image's preview and thumbnail, from the pick until they're ready
    let variantJob: VariantJob | undefined;
    const [variantProgress, setVariantProgress] = createSignal<Progress>();
    const [variantsReady, setVariantsReady] = createSignal(false);
    onSettled(() => () => {
        if (previewUrl !== undefined) URL.revokeObjectURL(previewUrl);
        variantJob?.cancel();
    });

    async function pick(file: File) {
        const pick = ++picks;
        setError(undefined);

        const contentType = RENDER_IMAGE_TYPES.find(
            (type) => type === file.type,
        );
        if (contentType === undefined) {
            setError('Choose an AVIF, PNG, JPEG or WebP image.');
            return;
        }

        let size: { width: number; height: number };
        try {
            size = await decode(file);
        } catch {
            if (pick === picks) setError("This image couldn't be read.");
            return;
        }
        if (pick !== picks) return;

        discard();
        previewUrl = URL.createObjectURL(file);
        setImage({ file, contentType, ...size, url: previewUrl });

        setVariantProgress({ label: 'Starting', fraction: 0 });
        const job = makeVariants(file, setVariantProgress);
        variantJob = job;
        job.result.then(
            () => {
                if (variantJob === job) setVariantsReady(true);
            },
            (cause: unknown) => {
                if (variantJob !== job) return;
                discard();
                setError(errorMessage(cause));
            },
        );
    }

    /** Drops the picked image and the preview and thumbnail made from it. */
    function discard() {
        if (previewUrl !== undefined) URL.revokeObjectURL(previewUrl);
        previewUrl = undefined;
        setImage(undefined);
        variantJob?.cancel();
        variantJob = undefined;
        setVariantProgress(undefined);
        setVariantsReady(false);
    }

    function clear() {
        // A pick still being read is dropped too
        picks++;
        discard();
        setError(undefined);
    }

    /** Whether a drag carries files, which the preview takes while enabled. */
    function acceptsDrag(e: DragEvent): boolean {
        return (
            options.enabled() &&
            (e.dataTransfer?.types.includes('Files') ?? false)
        );
    }

    function dragOver(e: DragEvent) {
        if (!acceptsDrag(e)) return;
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'copy';
        setDragging(true);
    }

    function dragLeave(e: DragEvent & { currentTarget: HTMLElement }) {
        // Moving onto a child of the preview leaves the preview itself too
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragging(false);
        }
    }

    function drop(e: DragEvent) {
        setDragging(false);
        if (!acceptsDrag(e)) return;
        e.preventDefault();
        const files = e.dataTransfer!.files;
        if (files.length !== 1) {
            setError('Drop one image.');
            return;
        }
        void pick(files[0]!);
    }

    return {
        image,
        error,
        dragging,
        variantProgress,
        variantsReady,
        variants: () => variantJob?.result,
        pick,
        clear,
        dragOver,
        dragLeave,
        drop,
    };
}
