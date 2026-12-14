// region Imports
import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import { presignPut } from '~/lib/r2-presign.ts';
import { createRouter } from '~/lib/router.ts';
import {
    RELEASE_UPLOAD_FINISH_WINDOW,
    RELEASE_UPLOAD_URL_SECONDS,
    STORAGE_BUCKET,
} from '~/v2/admin/constants.ts';
import { transaction, useAdminDatabase, type Audit } from '~/v2/admin/lib';
import { releaseAudit } from './audit';
import { buildRefusal, fileLocked, releaseRefusal } from './builds';
import { releaseError } from './errors';
import { sha256Hex, stagingKey } from './files';
import { guardRelease } from './managers/guard';
import {
    badRequest,
    notFound,
    parse,
    r2Failure,
    readJson,
    refuse,
    type Refusal,
} from './request';
import { buildId, releaseId, uploadFinish, uploadStart } from './schemas';
import {
    deleteUpload,
    getRelease,
    getUpload,
    lockRelease,
    recordUpload,
    startUpload,
    type BuildUpload,
} from './sql';
import type {
    ReleaseBuild,
    ReleaseResponse,
    ReleaseUploadResponse,
} from './types';
// endregion

/**
 * A build's file, under `/v2/admin/releases/{id}/builds/{buildId}`. Files go from the browser
 * straight to R2 through a presigned `PUT` URL, so a large file never passes through the Worker,
 * and wait at `staging/releases/<build id>/<file name>` until the build is published. Starting and
 * finishing an upload need manage on the release's project (403 `Forbidden` otherwise; see
 * managers/guard.ts); downloading the file is a read.
 *
 * 1. `POST …/upload` with `{ size, contentType, sha256 }`, the browser having hashed the file:
 *    records the upload in `admin.storage_uploads`, forgets any verified file the build had
 *    (the `PUT` replaces it), and answers `{ upload, release }` with the URL, which works for
 *    `RELEASE_UPLOAD_URL_SECONDS`. Only the latest upload of a build can be finished.
 * 2. The browser `PUT`s the file with the `Content-Type` sent.
 * 3. `POST …/upload/finish` with `{ uploadId }`: checks the object's size, then streams it
 *    through SHA-256, and records `size_bytes`, `sha256`, `content_type` and `uploaded_at`
 *    together. 422 `object_missing`, `size_mismatch` or `hash_mismatch` (with `expected` and
 *    `actual`) remove the object and the upload: start again. 404 for an upload that isn't the
 *    user's latest for the build, or has passed `RELEASE_UPLOAD_FINISH_WINDOW` (abandoned); 409
 *    when the build's file name changed meanwhile. 502 `r2_error` when R2 fails.
 *
 * A published build's file is locked (409). Both steps are audited as `release_build.upload`,
 * with `stage` `started` or `finished`. An abandoned upload leaves its row, so its object can be
 * found and removed.
 *
 * `GET …/file` downloads a draft build's verified file from staging, for checking it.
 */
export const uploads = createRouter();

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

uploads.post('/:id/builds/:buildId/upload', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.upload');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details = { id: id.data, buildId: build.data, stage: 'started' };
    const body = parse(uploadStart, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);

    const { size, contentType, sha256 } = body.data;
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const outcome = await transaction(db, async (): Promise<StartOutcome> => {
        const locked = await lockRelease(db, id.data);
        if (!locked) return { status: 'missing' };
        const found = uploadable(locked.release, build.data);
        if (found.status !== 'ok') return found;

        const key = stagingKey(build.data, found.build.fileName);
        // Signed first: without the R2 secrets it throws, and nothing is changed
        const request = await presignPut(
            c.env,
            STORAGE_BUCKET,
            key,
            RELEASE_UPLOAD_URL_SECONDS,
        );
        const uploadId = await startUpload(
            db,
            {
                buildId: build.data,
                key,
                size,
                contentType,
                sha256,
                userId: session.user_id,
            },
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
                release: (await getRelease(db, id.data))!,
            },
        };
    });

    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'refused':
            return refuse(c, audit, outcome.refusal, details);
        case 'started':
            return c.json<ReleaseUploadResponse>(outcome.answer);
    }
});
// endregion

// region Finish
/**
 * Drops an upload that can't be finished: its row, then its object, unless another upload of the
 * key has taken its place. A failed delete is logged; the object is replaced by the next upload
 * or removed with the build.
 */
async function discardUpload(
    c: Context<AppEnv>,
    upload: Pick<BuildUpload, 'id' | 'key'>,
): Promise<void> {
    const db = await useAdminDatabase(c);
    if (!(await deleteUpload(db, upload.id))) return;
    try {
        await c.env.ASSETS_BUCKET.delete(upload.key);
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

/** Answers a {@link Verification} that failed: 422, recorded as a `failure`, upload discarded. */
async function unverified(
    c: Context<AppEnv>,
    audit: Audit,
    upload: BuildUpload,
    result: Exclude<Verification, { status: 'verified' }>,
    details: Record<string, unknown>,
): Promise<Response> {
    await discardUpload(c, upload);
    if (result.status === 'missing') {
        await audit.record('failure', { reason: 'object_missing', ...details });
        return releaseError(
            c,
            422,
            'object_missing',
            'The file never reached storage. Upload it again.',
        );
    }
    const expected =
        result.status === 'size_mismatch' ? upload.expectedSize : upload.sha256;
    await audit.record('failure', {
        reason: result.status,
        expected,
        actual: result.actual,
        ...details,
    });
    return releaseError(
        c,
        422,
        result.status,
        result.status === 'size_mismatch'
            ? 'The stored file is not the size that was declared, so the upload was incomplete. Upload it again.'
            : 'The stored file does not match the hash that was declared, so it was damaged on the way. Upload it again.',
        { expected, actual: result.actual },
    );
}

type FinishOutcome =
    | { status: 'missing' }
    | { status: 'refused'; refusal: Refusal }
    | { status: 'replaced' }
    | { status: 'saved'; release: ReleaseResponse };

uploads.post('/:id/builds/:buildId/upload/finish', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.upload');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const details = { id: id.data, buildId: build.data, stage: 'finished' };
    const body = parse(uploadFinish, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, details);
    const { uploadId } = body.data;
    Object.assign(details, { uploadId });

    // region Check
    // Without a lock: verifying a large file takes a while. What it found is checked again below.
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const release = await getRelease(db, id.data);
    if (!release) return notFound(c);
    const found = uploadable(release, build.data);
    if (found.status === 'missing') return notFound(c);
    if (found.status === 'refused') {
        return refuse(c, audit, found.refusal, details);
    }

    const upload = await getUpload(db, uploadId, session.user_id);
    if (!upload || upload.expired) {
        if (upload) await discardUpload(c, upload);
        await audit.record('failure', {
            reason: upload ? 'upload_expired' : 'unknown_upload',
            ...details,
        });
        return releaseError(
            c,
            404,
            'not_found',
            'This upload has expired or was replaced by a newer one. Upload the file again.',
        );
    }
    if (upload.key !== stagingKey(build.data, found.build.fileName)) {
        await discardUpload(c, upload);
        return refuse(
            c,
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
        result = await verifyUpload(c.env.ASSETS_BUCKET, upload);
    } catch (error) {
        return r2Failure(c, audit, error, details);
    }
    if (result.status !== 'verified') {
        return unverified(c, audit, upload, result, details);
    }
    // endregion

    // region Record
    const outcome = await transaction(db, async (): Promise<FinishOutcome> => {
        const locked = await lockRelease(db, id.data);
        if (!locked) return { status: 'missing' };
        const again = uploadable(locked.release, build.data);
        if (again.status !== 'ok') return again;
        if (again.build.fileName !== found.build.fileName) {
            return { status: 'replaced' };
        }
        // Gone when a newer upload of the build started meanwhile; its object is the newer one's
        if (!(await deleteUpload(db, uploadId))) return { status: 'replaced' };

        await recordUpload(db, build.data, {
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
            release: (await getRelease(db, id.data))!,
        };
    });
    // endregion

    switch (outcome.status) {
        case 'missing':
            return notFound(c);
        case 'refused':
            return refuse(c, audit, outcome.refusal, details);
        case 'replaced':
            return refuse(
                c,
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
            // The build is a draft, which the public catalog doesn't show
            return c.json<ReleaseResponse>(outcome.release);
    }
});
// endregion

// region Download
uploads.get('/:id/builds/:buildId/file', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    const release = await getRelease(db, id.data);
    const found = release?.builds.find((b) => b.id === build.data);
    if (!found) return notFound(c);
    if (found.published) {
        return releaseError(
            c,
            409,
            'conflict',
            'This build is published; download it from the CDN.',
        );
    }
    if (!found.uploaded) {
        return releaseError(
            c,
            404,
            'not_found',
            'This build has no verified file yet.',
        );
    }

    let object: R2ObjectBody | null;
    try {
        object = await c.env.ASSETS_BUCKET.get(
            stagingKey(found.id, found.fileName),
        );
    } catch (error) {
        console.error('Could not read a staged build file', error);
        return releaseError(
            c,
            502,
            'r2_error',
            'The file storage could not be reached. Try again.',
        );
    }
    if (!object) {
        return releaseError(
            c,
            404,
            'not_found',
            'The staged file is missing. Upload it again.',
        );
    }
    return new Response(object.body, {
        headers: {
            'Content-Type': found.contentType ?? 'application/octet-stream',
            'Content-Length': String(object.size),
            'Content-Disposition': `attachment; filename="${found.fileName}"`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        },
    });
});
// endregion
