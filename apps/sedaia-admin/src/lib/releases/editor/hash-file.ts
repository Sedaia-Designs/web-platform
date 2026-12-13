import type { HashWorkerMessage } from './sha256';

/** A running {@link hashFile}: its result, and a way to stop it. */
export interface HashJob {
    /** The SHA-256 in lowercase hex, or a rejection with a message that can be shown as-is. */
    result: Promise<string>;
    /** Stops the work; `result` then never settles. */
    cancel(): void;
}

/**
 * Hashes a file with SHA-256 in a worker, reading it part by part.
 *
 * @param onProgress Called with the bytes read so far and the file's size.
 */
export function hashFile(
    file: Blob,
    onProgress: (read: number, total: number) => void,
): HashJob {
    const worker = new Worker(new URL('./hash-worker.ts', import.meta.url), {
        type: 'module',
        name: 'build-hash',
    });

    const result = new Promise<string>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<HashWorkerMessage>) => {
            const message = event.data;
            if (message.type === 'progress') {
                onProgress(message.read, message.total);
                return;
            }
            worker.terminate();
            if (message.type === 'error') {
                reject(
                    new Error(`The file couldn't be read: ${message.message}`),
                );
                return;
            }
            resolve(message.sha256);
        };
        worker.onerror = (event) => {
            event.preventDefault();
            worker.terminate();
            reject(
                new Error(
                    `The file couldn't be hashed: ${event.message || 'the worker failed to start'}.`,
                ),
            );
        };
    });

    worker.postMessage(file);
    return { result, cancel: () => worker.terminate() };
}
