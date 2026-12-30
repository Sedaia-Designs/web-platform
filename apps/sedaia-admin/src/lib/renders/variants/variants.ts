/**
 * The preview and thumbnail the editor makes from a render's image, matching what the legacy
 * `web-optimizer` script made for the creations already on the CDN: each fits within its box
 * (never enlarged), resized with Lanczos and saved as WebP at its quality, effort 6. The API
 * refuses a variant whose size isn't the image fit within its box, so its `RENDER_VARIANT_BOXES`
 * and `fitWithin` (`services/api-worker/src/v2/admin/renders/variants.ts`) must match these.
 */
export const VARIANTS = {
    preview: { width: 1920, height: 1080, quality: 82 },
    thumbnail: { width: 320, height: 320, quality: 72 },
} as const;

export type VariantName = keyof typeof VARIANTS;

/** The variants in the order they're made. */
export const VARIANT_NAMES = Object.keys(VARIANTS) as VariantName[];

/** A render's preview and thumbnail, as WebP files ready to upload. */
export type RenderVariants = Record<VariantName, Blob>;

/** One stage of making the variants, in the order they run. */
export type VariantStep = 'decode' | `${'resize' | 'encode'}-${VariantName}`;

/** What the variant worker posts back. */
export type VariantWorkerMessage =
    | { type: 'step'; step: VariantStep }
    | { type: 'done'; variants: Record<VariantName, ArrayBuffer> }
    | { type: 'error'; message: string };

interface Size {
    width: number;
    height: number;
}

/**
 * The size an image becomes when fit within a box, keeping its aspect ratio and never growing.
 * Rounds the way Pillow's `Image.thumbnail` does, picking whichever of the floor and ceiling of
 * the scaled side keeps the aspect ratio closest, so the files match the legacy script's.
 */
export function fitWithin(image: Size, box: Size): Size {
    const { width, height } = image;
    if (box.width >= width && box.height >= height) return { width, height };

    const aspect = width / height;
    if (box.width / box.height >= aspect) {
        const fit = roundAspect(box.height * aspect, (n) =>
            Math.abs(aspect - n / box.height),
        );
        return { width: fit, height: box.height };
    }
    const fit = roundAspect(box.width / aspect, (n) =>
        n === 0 ? 0 : Math.abs(aspect - box.width / n),
    );
    return { width: box.width, height: fit };
}

/** The floor or ceiling of `n` with the smaller error, the floor on a tie, and at least 1. */
function roundAspect(n: number, error: (candidate: number) => number): number {
    const floor = Math.floor(n);
    const ceil = Math.ceil(n);
    return Math.max(error(ceil) < error(floor) ? ceil : floor, 1);
}

/**
 * Each step's share of the work, roughly by how long it takes on a 4K image in Chromium:
 * shrinking it to the preview's size is the slowest, then encoding the preview at effort 6,
 * which takes longer the more detail a render has.
 */
const STEP_WEIGHTS: Record<VariantStep, number> = {
    decode: 2,
    'resize-preview': 12,
    'encode-preview': 10,
    'resize-thumbnail': 2,
    'encode-thumbnail': 1,
};

const STEPS = Object.keys(STEP_WEIGHTS) as VariantStep[];
const TOTAL_WEIGHT = STEPS.reduce((sum, step) => sum + STEP_WEIGHTS[step], 0);

/** What a step is doing, for the progress bar. */
export const STEP_LABELS: Record<VariantStep, string> = {
    decode: 'Reading the image',
    'resize-preview': 'Resizing the preview',
    'encode-preview': 'Encoding the preview',
    'resize-thumbnail': 'Resizing the thumbnail',
    'encode-thumbnail': 'Encoding the thumbnail',
};

/** How much of the work is done when `step` starts, from 0 to 1. */
export function stepFraction(step: VariantStep): number {
    let done = 0;
    for (const earlier of STEPS) {
        if (earlier === step) break;
        done += STEP_WEIGHTS[earlier];
    }
    return done / TOTAL_WEIGHT;
}
