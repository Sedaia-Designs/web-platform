import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createRequest } from '@sedaia/api/solid';
import { revalidate } from '@solidjs/router';
import { createSignal, onSettled } from 'solid-js';
import { downloadRenderImage, getRenderFiles } from '~/api';
import { makeVariants, type Progress, type VariantJob } from '../variants';
import { sendFiles, variantUploads } from './files';

/**
 * Making a saved render's preview and thumbnail again from its saved image (staged, or on the
 * CDN once published) and uploading them, replacing the ones it has or filling in missing ones.
 * The file check is refreshed either way, since a failure can leave one uploaded.
 */
export function createRegenerate() {
    let job: VariantJob | undefined;
    const [progress, setProgress] = createSignal<Progress>();
    onSettled(() => () => job?.cancel());

    async function regenerate(render: RenderResponse): Promise<void> {
        // Making them takes most of the time; uploading two small WebP files takes the rest
        const making = 0.85;
        try {
            setProgress({ label: 'Downloading the image', fraction: 0 });
            const file = await downloadRenderImage(render);
            job = makeVariants(file, (step) =>
                setProgress({
                    label: step.label,
                    fraction: step.fraction * making,
                }),
            );
            const variants = await job.result;
            job = undefined;
            await sendFiles(variantUploads(render.id, variants), (step) =>
                setProgress({
                    label: step.label,
                    fraction: making + step.fraction * (1 - making),
                }),
            );
        } finally {
            job = undefined;
            setProgress(undefined);
            revalidate(getRenderFiles.keyFor(render.id));
        }
    }

    return { request: createRequest(regenerate), progress };
}

export type Regenerate = ReturnType<typeof createRegenerate>;
