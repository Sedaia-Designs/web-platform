import {
    STEP_LABELS,
    stepFraction,
    VARIANT_NAMES,
    type RenderVariants,
    type VariantWorkerMessage,
} from './variants';

/** Where a long task is up to: what it's doing, and how much is done, from 0 to 1. */
export interface Progress {
    label: string;
    fraction: number;
}

/** A running {@link makeVariants}: its result, and a way to stop it. */
export interface VariantJob {
    /** The preview and thumbnail, or a rejection with a message that can be shown as-is. */
    result: Promise<RenderVariants>;
    /** Stops the work; `result` then never settles. */
    cancel(): void;
}

/**
 * Makes a render's preview and thumbnail from its image, in a worker, reporting each stage.
 *
 * @param onProgress Called as each stage starts, and with a fraction of 1 once both are made.
 */
export function makeVariants(
    file: File,
    onProgress: (progress: Progress) => void,
): VariantJob {
    const worker = new Worker(new URL('./variant-worker.ts', import.meta.url), {
        type: 'module',
        name: 'render-variants',
    });

    const result = new Promise<RenderVariants>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<VariantWorkerMessage>) => {
            const message = event.data;
            if (message.type === 'step') {
                onProgress({
                    label: STEP_LABELS[message.step],
                    fraction: stepFraction(message.step),
                });
                return;
            }
            worker.terminate();
            if (message.type === 'error') {
                reject(new Error(message.message));
                return;
            }
            onProgress({ label: 'Preview and thumbnail ready', fraction: 1 });
            resolve(
                Object.fromEntries(
                    VARIANT_NAMES.map((name) => [
                        name,
                        new Blob([message.variants[name]], {
                            type: 'image/webp',
                        }),
                    ]),
                ) as RenderVariants,
            );
        };
        worker.onerror = (event) => {
            event.preventDefault();
            worker.terminate();
            reject(
                new Error(
                    `The preview and thumbnail couldn't be made: ${event.message || 'the worker failed to start'}.`,
                ),
            );
        };
    });

    worker.postMessage(file);
    return { result, cancel: () => worker.terminate() };
}
