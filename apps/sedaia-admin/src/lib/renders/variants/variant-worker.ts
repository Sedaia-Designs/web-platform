import resize from '@jsquash/resize';
import encode from '@jsquash/webp/encode';
import {
    fitWithin,
    VARIANT_NAMES,
    VARIANTS,
    type VariantName,
    type VariantStep,
    type VariantWorkerMessage,
} from './variants';

/**
 * Makes a render's preview and thumbnail off the main thread, so the editor stays responsive
 * while a large image is resized and encoded. Takes the picked `File`, posts a `step` message as
 * each stage starts, and ends with `done` (the WebP bytes, transferred) or `error`.
 */

// The app's TypeScript config has the DOM library, not WebWorker's, so this is the worker's scope
const scope = self as unknown as {
    onmessage: ((event: MessageEvent<File>) => void) | null;
    postMessage(message: VariantWorkerMessage, transfer?: Transferable[]): void;
};

scope.onmessage = (event) => {
    makeVariants(event.data).catch((error: unknown) => {
        scope.postMessage({
            type: 'error',
            message: error instanceof Error ? error.message : String(error),
        });
    });
};

async function makeVariants(file: File): Promise<void> {
    step('decode');
    const pixels = await decode(file);

    const variants = {} as Record<VariantName, ArrayBuffer>;
    for (const name of VARIANT_NAMES) {
        const { quality, ...box } = VARIANTS[name];
        const size = fitWithin(pixels, box);

        step(`resize-${name}`);
        const scaled =
            size.width === pixels.width && size.height === pixels.height
                ? pixels
                : await resize(pixels, {
                      ...size,
                      method: 'lanczos3',
                      fitMethod: 'stretch',
                      // As Pillow does: resampled in the image's own gamma, alpha premultiplied
                      premultiply: true,
                      linearRGB: false,
                  });

        step(`encode-${name}`);
        variants[name] = await encode(scaled, { quality, method: 6 });
    }

    scope.postMessage({ type: 'done', variants }, Object.values(variants));
}

/**
 * The image's pixels, upright: the browser applies its EXIF orientation, as the legacy script's
 * `exif_transpose` did. Any format the browser can show works, AVIF included.
 */
async function decode(file: File): Promise<ImageData> {
    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(file, {
            imageOrientation: 'from-image',
            premultiplyAlpha: 'none',
        });
    } catch {
        throw new Error("This image couldn't be read.");
    }
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (context === null) throw new Error("This browser can't resize images.");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, canvas.width, canvas.height);
}

function step(step: VariantStep) {
    scope.postMessage({ type: 'step', step });
}
