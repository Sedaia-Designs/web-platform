import { finishBuildUpload, putBuildFile, startBuildUpload } from '~/api';
import { sendFiles } from '~/lib/renders/editor';
import type { Progress } from '~/lib/renders/variants';
import type { ReleaseResponse } from '~/types';
import { buildFileProblem, uploadContentType } from './builds';
import { hashFile, type HashJob } from './hash-file';

/** The stage an upload is at, for the progress bar's label and stripes. */
export type UploadStage = 'hashing' | 'uploading' | 'verifying';

export interface BuildUploadProgress extends Progress {
    stage: UploadStage;
}

export interface BuildUploadOptions {
    onProgress: (progress: BuildUploadProgress) => void;
    /** Stops the upload at whatever stage it's at; it then rejects with the signal's reason. */
    signal?: AbortSignal;
    /** Hashes the file; the worker by default, swapped in tests. */
    hash?: (
        file: Blob,
        onProgress: (read: number, total: number) => void,
    ) => HashJob;
}

/**
 * Replaces a build's file: hashes it with SHA-256 in a worker, starts a presigned upload with its
 * size, type and hash, `PUT`s it with byte progress, then has the API verify it. Answers the
 * release, whose build then carries the verified size and hash.
 *
 * @throws {Error} When the file can't be uploaded (empty, too large), can't be read, or the API or
 *     the bucket refuses a step, with a message that can be shown as-is.
 */
export async function uploadBuildFile(
    releaseId: string,
    buildId: string,
    file: File,
    options: BuildUploadOptions,
): Promise<ReleaseResponse> {
    const { onProgress, signal } = options;
    const problem = buildFileProblem(file);
    if (problem !== undefined) throw new Error(problem);
    signal?.throwIfAborted();

    const job = (options.hash ?? hashFile)(file, (read, total) =>
        onProgress({
            stage: 'hashing',
            label: 'Hashing the file',
            fraction: total === 0 ? 0 : read / total,
        }),
    );
    onProgress({ stage: 'hashing', label: 'Hashing the file', fraction: 0 });
    const sha256 = await abortable(job, signal);

    const started = await startBuildUpload(releaseId, buildId, {
        size: file.size,
        contentType: uploadContentType(file),
        sha256,
    });
    signal?.throwIfAborted();

    await sendFiles(
        [
            {
                label: 'Uploading the file',
                file,
                send: (progress) =>
                    putBuildFile(started.upload, file, progress, signal),
            },
        ],
        (progress) => onProgress({ ...progress, stage: 'uploading' }),
    );

    onProgress({
        stage: 'verifying',
        label: 'Verifying the upload',
        fraction: 1,
    });
    return finishBuildUpload(releaseId, buildId, started.upload.id);
}

/** A hash job's result that rejects, stopping the job, once `signal` aborts. */
function abortable(job: HashJob, signal?: AbortSignal): Promise<string> {
    if (signal === undefined) return job.result;
    return new Promise<string>((resolve, reject) => {
        const abort = () => {
            job.cancel();
            reject(signal.reason);
        };
        if (signal.aborted) {
            abort();
            return;
        }
        signal.addEventListener('abort', abort, { once: true });
        job.result
            .then(resolve, reject)
            .finally(() => signal.removeEventListener('abort', abort));
    });
}
