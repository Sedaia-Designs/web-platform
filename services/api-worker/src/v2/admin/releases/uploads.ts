// region Imports
import { createRouter } from '~/lib/router.ts';
import { useAdminDatabase } from '~/v2/admin/lib';
import { releaseAudit } from './audit';
import { releaseError } from './errors';
import { stagingKey } from './files';
import { guardRelease } from './managers/guard';
import { badRequest, notFound, parse, readJson } from './request';
import { refusedResponse, userContext } from './respond';
import { buildId, releaseId, uploadFinish, uploadStart } from './schemas';
import { finishUpload, startUpload } from './service';
import { getRelease } from './sql';
import type { ReleaseResponse, ReleaseUploadResponse } from './types';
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

// region Start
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

    const outcome = await startUpload(
        await userContext(c, audit),
        id.data,
        build.data,
        body.data,
        details,
    );
    if (!outcome.ok) return refusedResponse(c, outcome);
    return c.json<ReleaseUploadResponse>(outcome.answer);
});
// endregion

// region Finish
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

    const outcome = await finishUpload(
        await userContext(c, audit),
        id.data,
        build.data,
        uploadId,
        details,
    );
    if (!outcome.ok) return refusedResponse(c, outcome);
    // The build is a draft, which the public catalog doesn't show
    return c.json<ReleaseResponse>(outcome.release);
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
