import { hashBlob, type HashWorkerMessage } from './sha256';

/**
 * Hashes a build's file off the main thread, so the editor stays responsive while a large file
 * is read. Takes the picked `File`, posts `progress` after each part, and ends with `done` (the
 * SHA-256 in hex) or `error`.
 */

// The app's TypeScript config has the DOM library, not WebWorker's, so this is the worker's scope
const scope = self as unknown as {
    onmessage: ((event: MessageEvent<Blob>) => void) | null;
    postMessage(message: HashWorkerMessage): void;
};

scope.onmessage = (event) => {
    hashBlob(event.data, (read, total) =>
        scope.postMessage({ type: 'progress', read, total }),
    ).then(
        (sha256) => scope.postMessage({ type: 'done', sha256 }),
        (error: unknown) =>
            scope.postMessage({
                type: 'error',
                message: error instanceof Error ? error.message : String(error),
            }),
    );
};
