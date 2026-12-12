import { RELEASE_STAGING_PREFIX } from '~/v2/admin/constants.ts';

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
