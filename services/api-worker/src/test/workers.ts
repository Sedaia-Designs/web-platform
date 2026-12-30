import { createHash, webcrypto } from 'node:crypto';

/**
 * Test-only stand-ins for the Workers runtime pieces the API uses outside Node: an R2 bucket kept
 * in memory, and the `FixedLengthStream` and `crypto.DigestStream` globals.
 */

/** An object in {@link memoryBucket}: its bytes and the content type it was stored with. */
export interface MemoryObject {
    bytes: Uint8Array;
    contentType?: string;
}

/** Reads an R2 `put` body into bytes. */
async function readBody(
    body: ReadableStream | ArrayBuffer | ArrayBufferView | string | null,
): Promise<Uint8Array> {
    if (body === null) return new Uint8Array();
    if (typeof body === 'string') return new TextEncoder().encode(body);
    if (body instanceof ReadableStream) {
        return new Uint8Array(await new Response(body).arrayBuffer());
    }
    if (ArrayBuffer.isView(body)) {
        return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    }
    return new Uint8Array(body);
}

/**
 * An R2 bucket kept in a `Map`, with the methods the API calls: `head`, `get`, `put`, `delete` (a
 * key or a list of keys) and `list` (by prefix, in one page).
 *
 * @return The bucket to pass as a binding, and its objects by key.
 */
export function memoryBucket() {
    const objects = new Map<string, MemoryObject>();
    const meta = (key: string, object: MemoryObject) => ({
        key,
        size: object.bytes.byteLength,
        httpMetadata: { contentType: object.contentType },
    });

    const bucket = {
        async head(key: string) {
            const object = objects.get(key);
            return object ? meta(key, object) : null;
        },
        async get(key: string) {
            const object = objects.get(key);
            if (!object) return null;
            return {
                ...meta(key, object),
                body: new ReadableStream<Uint8Array>({
                    start(controller) {
                        controller.enqueue(object.bytes.slice());
                        controller.close();
                    },
                }),
            };
        },
        async put(
            key: string,
            body:
                ReadableStream | ArrayBuffer | ArrayBufferView | string | null,
            options?: { httpMetadata?: { contentType?: string } },
        ) {
            const object = {
                bytes: await readBody(body),
                contentType: options?.httpMetadata?.contentType,
            };
            objects.set(key, object);
            return meta(key, object);
        },
        async delete(keys: string | string[]) {
            for (const key of [keys].flat()) objects.delete(key);
        },
        async list(options: { prefix?: string } = {}) {
            const prefix = options.prefix ?? '';
            return {
                objects: [...objects.keys()]
                    .filter((key) => key.startsWith(prefix))
                    .sort()
                    .map((key) => meta(key, objects.get(key)!)),
                truncated: false,
                delimitedPrefixes: [],
            };
        },
    };
    return { bucket: bucket as unknown as R2Bucket, objects };
}

/** `crypto.DigestStream`: a writable stream whose `digest` resolves once it's closed. */
class NodeDigestStream extends WritableStream<Uint8Array> {
    readonly digest: Promise<ArrayBuffer>;

    constructor(algorithm: string) {
        const hash = createHash(algorithm.replace('-', '').toLowerCase());
        let resolve!: (digest: ArrayBuffer) => void;
        const digest = new Promise<ArrayBuffer>((r) => (resolve = r));
        super({
            write: (chunk) => {
                hash.update(chunk);
            },
            close: () => {
                const bytes = hash.digest();
                resolve(
                    bytes.buffer.slice(
                        bytes.byteOffset,
                        bytes.byteOffset + bytes.byteLength,
                    ) as ArrayBuffer,
                );
            },
        });
        this.digest = digest;
    }
}

/** `FixedLengthStream`: passes the stream through, as the real one does at its length. */
class NodeFixedLengthStream extends TransformStream {
    constructor(_length: number) {
        super();
    }
}

/**
 * Installs `FixedLengthStream` and `crypto.DigestStream` on the globals.
 *
 * @return A function that removes them again.
 */
export function stubWorkersGlobals(): () => void {
    const globals = globalThis as { FixedLengthStream?: unknown };
    globals.FixedLengthStream = NodeFixedLengthStream;
    Object.defineProperty(webcrypto, 'DigestStream', {
        value: NodeDigestStream,
        configurable: true,
    });
    return () => {
        delete globals.FixedLengthStream;
        delete (webcrypto as { DigestStream?: unknown }).DigestStream;
    };
}

/** The SHA-256 of some bytes, in lowercase hex. */
export function sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
}
