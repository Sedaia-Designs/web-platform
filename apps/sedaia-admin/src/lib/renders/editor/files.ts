import { uploadRenderVariant, type UploadProgress } from '~/api';
import { VARIANT_NAMES, type Progress, type VariantName } from '../variants';

/** One file a save or regeneration uploads, with what the progress bar says while it goes. */
export interface FileUpload {
    label: string;
    file: Blob;
    send: (onProgress: UploadProgress) => Promise<void>;
}

/** The preview and thumbnail's uploads, for {@link sendFiles}. */
export function variantUploads(
    id: string,
    variants: Record<VariantName, Blob>,
): FileUpload[] {
    return VARIANT_NAMES.map((name) => ({
        label: `Uploading the ${name}`,
        file: variants[name],
        send: (onProgress) =>
            uploadRenderVariant(id, name, variants[name], onProgress),
    }));
}

/** Uploads files one after another, reporting them as one bar filled by bytes sent. */
export async function sendFiles(
    uploads: FileUpload[],
    onProgress: (progress: Progress) => void,
): Promise<void> {
    const total = uploads.reduce((sum, upload) => sum + upload.file.size, 0);
    let sent = 0;
    for (const upload of uploads) {
        onProgress({ label: upload.label, fraction: sent / total });
        await upload.send((bytes) =>
            onProgress({
                label: upload.label,
                fraction: (sent + bytes) / total,
            }),
        );
        sent += upload.file.size;
    }
}
