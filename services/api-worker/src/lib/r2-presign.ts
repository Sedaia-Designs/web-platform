import { AwsClient } from 'aws4fetch';

/** What presigning reads from the Worker's bindings: an R2 API token and the account it's in. */
export interface PresignEnv {
    R2_ACCESS_KEY_ID?: string;
    R2_SECRET_ACCESS_KEY?: string;
    R2_ACCOUNT_ID?: string;
}

/** A presigned request the browser sends straight to R2. */
export interface PresignedRequest {
    url: string;
    method: 'PUT';
    /** When the URL stops working, as an ISO date. A request already started keeps going. */
    expiresAt: string;
}

/**
 * Signs a `PUT` URL for one object through R2's S3 API, so the browser uploads it without the
 * bytes passing through the Worker. Only the bucket, key and expiry are signed: the uploaded size
 * and content aren't, so the route that finishes the upload checks them.
 *
 * @param env The R2 API token and account ID.
 * @param bucket The bucket's name, such as `STORAGE_BUCKET`.
 * @param key The object key; each segment is percent-encoded here.
 * @param seconds How long the URL can be used to start the upload.
 * @throws Error When the token or account ID isn't set.
 */
export async function presignPut(
    env: PresignEnv,
    bucket: string,
    key: string,
    seconds: number,
): Promise<PresignedRequest> {
    const accessKeyId = env.R2_ACCESS_KEY_ID;
    const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
    const accountId = env.R2_ACCOUNT_ID;
    if (!accessKeyId || !secretAccessKey || !accountId) {
        throw new Error(
            'Uploads need R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_ACCOUNT_ID',
        );
    }

    const client = new AwsClient({
        accessKeyId,
        secretAccessKey,
        service: 's3',
        region: 'auto',
    });
    const path = [bucket, ...key.split('/')].map(encodeURIComponent).join('/');
    const url = new URL(
        `https://${accountId}.r2.cloudflarestorage.com/${path}`,
    );
    url.searchParams.set('X-Amz-Expires', String(seconds));
    const signed = await client.sign(new Request(url, { method: 'PUT' }), {
        aws: { signQuery: true },
    });
    return {
        url: signed.url,
        method: 'PUT',
        expiresAt: new Date(Date.now() + seconds * 1000).toISOString(),
    };
}
