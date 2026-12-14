import { presignPut } from '~/lib/r2-presign.ts';
import {
    RELEASE_UPLOAD_FINISH_WINDOW,
    RELEASE_UPLOAD_URL_SECONDS,
    STORAGE_BUCKET,
} from '~/v2/admin/constants.ts';
import { transaction } from '~/v2/admin/lib';
import { buildRefusal, fileLocked, releaseRefusal } from '../builds';
import { sha256Hex, stagingKey } from '../files';
import type { Refusal } from '../request';
import type { UploadStartInput } from '../schemas';
import {
    deleteUpload,
    getRelease,
    getUpload,
    lockRelease,
    recordUpload,
    startUpload as insertUpload,
    type BuildUpload,
} from '../sql';
import type {
    ReleaseBuild,
    ReleaseResponse,
    ReleaseUploadResponse,
} from '../types';
import { uploadOwner } from './actor';
import {
    missing,
    type Outcome,
    type ReleaseContext,
    type Refused,
} from './outcome';
import { r2Failure, refuse } from './refusals';

// region Rules
/** Finds a build of a release and checks its file can change. */
function uploadable(
    release: ReleaseResponse,
    id: string,
):
    | { status: 'missing' }
    | { status: 'refused'; refusal: Refusal }
    | { status: 'ok'; build: ReleaseBuild } {
    const build = release.builds.find((b) => b.id === id);
    if (!build) return { status: 'missing' };
    const refusal = releaseRefusal(release) ?? buildRefusal(build);
    if (refusal) return { status: 'refused', refusal };
    if (fileLocked(release, build)) {
        return {
            status: 'refused',
            refusal: {
                status: 409,
                reason: 'locked',
                message:
                    "This build has been published or scheduled, so its file can't be replaced. Add a new build instead.",
            },
        };
    }
    return { status: 'ok', build };
}
// endregion

// region Start
type StartOutcome =
    | { status: 'missing' }
    | { status: 'refused'; refusal: Refusal }
    | { status: 'started'; answer: ReleaseUploadResponse };

/**
 * Starts a build's file upload: presigns the `PUT` URL, records the upload and records
 * `release_build.upload` (`started`) as a `success` inside the transaction.
 *
 * @param details The audit details every entry of the request carries.
 * @param input The parsed request body.
 * @return The URL and the release, or the refusal, audited as a `failure` unless it's a 404.
 */
export async function startUpload(
    ctx: ReleaseContext,
    releaseId: string,
    buildId: string,
    input: UploadStartInput,
    details: Record<string, unknown>,
): Promise<Outcome<{ answer: ReleaseUploadResponse }>> {
    const { db, env, audit } = ctx;
    const { size, contentType, sha256 } = input;
    const owner = uploadOwner(ctx.actor);
    const outcome = await transaction(db, async (): Promise<StartOutcome> => {
        const locked = await lockRelease(db, releaseId);
        if (!locked) return { status: 'missing' };
        const found = uploadable(locked.release, buildId);
        if (found.status !== 'ok') return found;

        const key = stagingKey(buildId, found.build.fileName);
        // Signed first: without the R2 secrets it throws, and nothing is changed
        const request = await presignPut(
            env,
            STORAGE_BUCKET,
            key,
            RELEASE_UPLOAD_URL_SECONDS,
        );
        const uploadId = await insertUpload(
            db,
            { buildId, key, size, contentType, sha256, ...owner },
            RELEASE_UPLOAD_FINISH_WINDOW,
        );
        await audit.success({
            ...details,
            uploadId,
            key,
            size,
            sha256,
            contentType,
            replaced: found.build.uploaded,
        });
        return {
            status: 'started',
            answer: {
                upload: {
                    id: uploadId,
                    url: request.url,
                    method: request.method,
                    headers: { 'Content-Type': contentType },
                    expiresAt: request.expiresAt,
                },
                release: (await getRelease(db, releaseId))!,
            },
        };
    });

    switch (outcome.status) {
        case 'missing':
            return missing();
        case 'refused':
            return refuse(audit, outcome.refusal, details);
        case 'started':
            return { ok: true, answer: outcome.answer };
    }
}
// endregion

// region Finish
/**
 * Drops an upload that can't be finished: its row, then its object, unless another upload of the
 * key has taken its place. A failed delete is logged; the object is replaced by the next upload
 * or removed with the build.
 */
async function discardUpload(
    ctx: ReleaseContext,
    upload: Pick<BuildUpload, 'id' | 'key'>,
): Promise<void> {
    if (!(await deleteUpload(ctx.db, upload.id))) return;
    try {
        await ctx.env.ASSETS_BUCKET.delete(upload.key);
    } catch (error) {
        console.error(`Could not remove the upload ${upload.key}`, error);
    }
}

/** What R2 holds for an upload, measured against what it declared. */
type Verification =
    | { status: 'missing' }
    | { status: 'size_mismatch'; actual: number }
    | { status: 'hash_mismatch'; actual: string }
    | { status: 'verified' };

/**
 * Checks an uploaded object: its size first, from `head()`, then its SHA-256, streamed so the
 * file is never in memory at once.
 *
 * @throws Error When R2 fails.
 */
export async function verifyUpload(
    bucket: R2Bucket,
    upload: Pick<BuildUpload, 'key' | 'expectedSize' | 'sha256'>,
): Promise<Verification> {
    const head = await bucket.head(upload.key);
    if (!head) return { status: 'missing' };
    if (head.size !== upload.expectedSize) {
        return { status: 'size_mismatch', actual: head.size };
    }
    const object = await bucket.get(upload.key);
    if (!object) return { status: 'missing' };
    const actual = await sha256Hex(object.body);
    if (actual !== upload.sha256) return { status: 'hash_mismatch', actual };
    return { status: 'verified' };
}

/** {@link Refused} 422 for a {@link Verification} that failed, recorded as a `failure`, upload discarded. */
async function unverified(
    ctx: ReleaseContext,
    upload: BuildUpload,
    result: Exclude<Verification, { status: 'verified' }>,
    details: Record<string, unknown>,
): Promise<Refused> {
    const { audit } = ctx;
    await discardUpload(ctx, upload);
    if (result.status === 'missing') {
        await audit.record('failure', { reason: 'object_missing', ...details });
        return {
            ok: false,
            status: 422,
            code: 'object_missing',
            message: 'The file never reached storage. Upload it again.',
        };
    }
    const expected =
        result.status === 'size_mismatch' ? upload.expectedSize : upload.sha256;
    await audit.record('failure', {
        reason: result.status,
        expected,
        actual: result.actual,
        ...details,
    });
    return {
        ok: false,
        status: 422,
        code: result.status,
        message:
            result.status === 'size_mismatch'
                ? 'The stored file is not the size that was declared, so the upload was incomplete. Upload it again.'
                : 'The stored file does not match the hash that was declared, so it was damaged on the way. Upload it again.',
        extra: { expected, actual: result.actual },
    };
}

type FinishOutcome =
    | { status: 'missing' }
    | { status: 'refused'; refusal: Refusal }
    | { status: 'replaced' }
    | { status: 'saved'; release: ReleaseResponse };

/**
 * Finishes a build's file upload: checks the upload, verifies the object in R2, then records the
 * file and `release_build.upload` (`finished`) as a `success` inside the transaction.
 *
 * @param details The audit details every entry of the request, including `uploadId`.
 * @return The release as stored, or the refusal, audited as a `failure` unless it's a 404.
 */
export async function finishUpload(
    ctx: ReleaseContext,
    releaseId: string,
    buildId: string,
    uploadId: string,
    details: Record<string, unknown>,
): Promise<Outcome<{ release: ReleaseResponse }>> {
    const { db, env, audit } = ctx;

    // region Check
    // Without a lock: verifying a large file takes a while. What it found is checked again below.
    const owner = uploadOwner(ctx.actor);
    const release = await getRelease(db, releaseId);
    if (!release) return missing();
    const found = uploadable(release, buildId);
    if (found.status === 'missing') return missing();
    if (found.status === 'refused') {
        return refuse(audit, found.refusal, details);
    }

    const upload = await getUpload(
        db,
        uploadId,
        'userId' in owner ? owner.userId : owner,
    );
    if (!upload || upload.expired) {
        if (upload) await discardUpload(ctx, upload);
        await audit.record('failure', {
            reason: upload ? 'upload_expired' : 'unknown_upload',
            ...details,
        });
        return {
            ok: false,
            status: 404,
            code: 'not_found',
            message:
                'This upload has expired or was replaced by a newer one. Upload the file again.',
        };
    }
    if (upload.key !== stagingKey(buildId, found.build.fileName)) {
        await discardUpload(ctx, upload);
        return refuse(
            audit,
            {
                status: 409,
                reason: 'file_renamed',
                message:
                    "The build's file name changed during the upload. Upload the file again.",
            },
            details,
        );
    }
    // endregion

    // region Verify
    let result: Verification;
    try {
        result = await verifyUpload(env.ASSETS_BUCKET, upload);
    } catch (error) {
        return r2Failure(audit, error, details);
    }
    if (result.status !== 'verified') {
        return unverified(ctx, upload, result, details);
    }
    // endregion

    // region Record
    const outcome = await transaction(db, async (): Promise<FinishOutcome> => {
        const locked = await lockRelease(db, releaseId);
        if (!locked) return { status: 'missing' };
        const again = uploadable(locked.release, buildId);
        if (again.status !== 'ok') return again;
        if (again.build.fileName !== found.build.fileName) {
            return { status: 'replaced' };
        }
        // Gone when a newer upload of the build started meanwhile; its object is the newer one's
        if (!(await deleteUpload(db, uploadId))) return { status: 'replaced' };

        await recordUpload(db, buildId, {
            size: upload.expectedSize,
            sha256: upload.sha256,
            contentType: upload.contentType,
        });
        await audit.success({
            ...details,
            size: upload.expectedSize,
            sha256: upload.sha256,
            contentType: upload.contentType,
        });
        return {
            status: 'saved',
            release: (await getRelease(db, releaseId))!,
        };
    });
    // endregion

    switch (outcome.status) {
        case 'missing':
            return missing();
        case 'refused':
            return refuse(audit, outcome.refusal, details);
        case 'replaced':
            return refuse(
                audit,
                {
                    status: 409,
                    reason: 'upload_replaced',
                    message:
                        'The build changed or a newer upload started while this one was checked. Reload the release.',
                },
                details,
            );
        case 'saved':
            return { ok: true, release: outcome.release };
    }
}
// endregion
