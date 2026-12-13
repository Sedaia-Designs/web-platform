import {
    RELEASE_DOWNLOADS_PREFIX,
    RELEASE_STAGING_PREFIX,
} from '~/v2/admin/constants.ts';
import { displayMajor } from './versions';

/** Where an unpublished build's file waits in R2 until it's published. */
export function stagingKey(buildId: string, fileName: string): string {
    return `${RELEASE_STAGING_PREFIX}${buildId}/${fileName}`;
}

/**
 * The SHA-256 of a stream, in lowercase hex. It goes through `crypto.DigestStream`, so a large
 * file is never in memory at once.
 */
export async function sha256Hex(body: ReadableStream): Promise<string> {
    const digest = new crypto.DigestStream('SHA-256');
    await body.pipeTo(digest);
    const bytes = new Uint8Array(await digest.digest);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
        '',
    );
}

/**
 * Where a published build's file goes, without `downloads/`, as the legacy tables store it:
 * `<cdn prefix><branch>/<prefix><major>/[<version>/]<file name>`, the version folder only for a
 * project with `versionFolders`.
 */
export function cdnPath(
    project: { cdnPrefix: string; versionFolders: boolean },
    branch: { key: string; prefix: string },
    version: string,
    fileName: string,
): string {
    const major = displayMajor(branch.prefix, version);
    const folder = project.versionFolders ? `${version}/` : '';
    return `${project.cdnPrefix}${branch.key}/${major}/${folder}${fileName}`;
}

/** The R2 key of a CDN path. */
export function downloadsKey(path: string): string {
    return `${RELEASE_DOWNLOADS_PREFIX}${path}`;
}

/**
 * Copies one R2 object to another key, streamed with its length, since R2 can't copy or move
 * objects through the binding.
 *
 * @param contentType The copy's content type; the original's when left out.
 * @throws Error When the object is gone, or R2 fails.
 */
export async function copyObject(
    bucket: R2Bucket,
    from: string,
    to: string,
    contentType?: string | null,
): Promise<void> {
    const object = await bucket.get(from);
    if (!object) {
        throw new Error(`R2 object ${from} vanished while being copied`);
    }
    await bucket.put(
        to,
        object.body.pipeThrough(new FixedLengthStream(object.size)),
        {
            httpMetadata: contentType
                ? { ...object.httpMetadata, contentType }
                : object.httpMetadata,
        },
    );
}

/**
 * Deletes a build's files: everything in its staging folder (a renamed or abandoned upload
 * included) and, once published, its CDN file.
 *
 * @param removed Collects each deleted key, those deleted before a failure included.
 * @return How many objects were deleted.
 */
export async function deleteBuildFiles(
    bucket: R2Bucket,
    build: { id: string; cdnPath: string | null },
    removed?: string[],
): Promise<number> {
    if (!/^[0-9a-f-]{36}$/.test(build.id)) {
        throw new Error(`Refusing to delete the files of build ${build.id}`);
    }
    const folder = `${RELEASE_STAGING_PREFIX}${build.id}/`;
    let deleted = 0;
    let cursor: string | undefined;
    do {
        const page = await bucket.list({ prefix: folder, cursor });
        const keys = page.objects.map((object) => object.key);
        if (keys.length > 0) {
            await bucket.delete(keys);
            removed?.push(...keys);
            deleted += keys.length;
        }
        cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);

    if (build.cdnPath !== null) {
        const key = downloadsKey(build.cdnPath);
        await bucket.delete(key);
        removed?.push(key);
        deleted += 1;
    }
    return deleted;
}
