// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import { checkAccess } from './access';
import { storageAudit } from './audit';
import {
    badRequest,
    notFound,
    notImplemented,
    openStorageRequest,
    parse,
    readJson,
    refuse,
    storageBodyLimit,
    useConfirmation,
} from './request';
import { idParam, uploadBody } from './schemas';
import { getUpload } from './sql';
// endregion

/**
 * Uploads, under `/v2/admin/storage/uploads`. Files go straight from the browser to R2
 * through a presigned PUT URL, so their bytes never pass through the Worker and its
 * 128 MB memory limit doesn't apply.
 *
 * 1. `POST /uploads` starts the upload and answers the presigned URL.
 * 2. The browser PUTs the file to R2.
 * 3. `POST /uploads/{id}/finish` verifies the object and records it.
 *
 * A Worker cron trigger (not here) deletes expired `admin.storage_uploads` rows and any
 * objects they left behind without an `admin.storage_objects` row.
 *
 * Needs the secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` (an R2 API token
 * limited to this bucket, object read and write), the var `R2_ACCOUNT_ID`, and a CORS
 * rule on the bucket allowing `PUT` from `https://admin.sedaia-designs.org` and the
 * local dev origin.
 */
export const create = createRouter();

// region POST /uploads
/**
 * `POST /uploads`: start an upload.
 *
 * Body: `{ key, size, contentType, overwrite }`.
 *
 * Needs: `write` on the key's folder, or `delete` when `overwrite` is true. Overwriting
 * also needs a danger confirmation (`/auth/check`): a public file's old copies stay
 * cached, so it's destructive. It depends on the body, so the handler uses it up after
 * the access check passes, rather than as route middleware.
 *
 * 1. Normalize the key and check access. A key the user can't `read` answers 404.
 * 2. Refuse a key that already exists unless `overwrite`, and a missing one if it is
 *    (409).
 * 3. Check the extension and content type against the allowlist: images, video,
 *    archives, `.blend`, PDF, fonts. Never HTML, JavaScript or (for now) SVG, since
 *    everything is served from our own domain and could be used for phishing or script
 *    injection on `assets.sedaia-designs.org`. Check any quota.
 * 4. Insert an `admin.storage_uploads` row, then sign a PUT URL with `aws4fetch` for
 *    that one key, with the content type and length signed in, expiring in 10 minutes
 *    (the row's `expires_at`).
 *
 * Answers `{ id, url, expiresAt }`.
 *
 * Audit: `storage.overwrite` when the body's `overwrite` is true, else
 * `storage.upload`: `denied` for missing access, `failure` for an existing or missing
 * key, a refused file type or a quota. A started upload records nothing; `/finish`
 * records the success.
 */
create.post('/', storageBodyLimit, async (c) => {
    // region Request
    const request = await openStorageRequest(c);
    const body = parse(uploadBody, await readJson(c));
    const audit = await storageAudit(
        c,
        body.ok && body.data.overwrite ? 'storage.overwrite' : 'storage.upload',
    );
    if (!body.ok) return badRequest(c, body.message, audit);
    const { bucket, key, overwrite } = body.data;
    const target = { bucket, key, size: body.data.size };
    // endregion

    // region Access
    const access = checkAccess(
        request.grants,
        bucket,
        key,
        overwrite ? 'delete' : 'write',
    );
    if (!access.ok) return refuse(c, audit, access, target);

    if (overwrite) {
        const unconfirmed = await useConfirmation(c, request, audit, target);
        if (unconfirmed) return unconfirmed;
    }
    // endregion

    // TODO: refuse an existing key unless overwrite (and a missing one if it is),
    //       check body.data.contentType against the allowlist and any quota, insert
    //       the admin.storage_uploads row, and sign the PUT URL with aws4fetch
    return notImplemented(c);
});
// endregion

// region POST /uploads/{id}/finish
/**
 * `POST /uploads/{id}/finish`: verify an uploaded object and record it.
 *
 * Needs: to be the upload row's `user_id`. Any other user, or an expired or unknown
 * upload, gets 404.
 *
 * `head()`s the object through `ASSETS_BUCKET` and checks its size and content type
 * against the row's `expected_size` and `content_type`.
 *
 * - **Match:** in one transaction, upsert the `admin.storage_objects` row (`uploaded_by`
 *   this user), write the audit entry (`storage.upload`, or `storage.overwrite` when the
 *   row's `overwrite` is true, with bucket, key and size), and delete the upload row.
 *   After an overwrite, purge the file's URL on `assets.sedaia-designs.org` with the
 *   `CLOUDFLARE_PURGE_TOKEN` secret. Answers the file's details, as `GET /object` does.
 * - **Missing or mismatched:** delete the object and the upload row, and answer 422.
 *
 * Audit: `storage.upload`, or `storage.overwrite` once the row shows `overwrite`:
 * `success` in the finishing transaction, `failure` for a mismatch. An unknown, expired
 * or other user's upload records `storage.upload` `denied`.
 */
create.post('/:id/finish', async (c) => {
    // region Request
    const { session, db, grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.upload');

    const params = parse(idParam, c.req.param());
    if (!params.ok) return notFound(c, audit, { reason: 'unknown_upload' });
    const { id } = params.data;
    // endregion

    // region Load Upload
    // Only the caller's own uploads load, so another user's reads as missing
    const upload = await getUpload(db, id, session.user_id);
    if (!upload)
        return notFound(c, audit, { reason: 'unknown_upload', uploadId: id });
    if (upload.expired)
        return notFound(c, audit, { reason: 'upload_expired', uploadId: id });

    // Every entry from here on records what the upload does
    const finishing = upload.overwrite
        ? await storageAudit(c, 'storage.overwrite')
        : audit;
    const target = { bucket: upload.bucket, key: upload.key, uploadId: id };
    // endregion

    // region Access
    // Checked again: the grant may have changed since the upload started
    const access = checkAccess(
        grants,
        upload.bucket,
        upload.key,
        upload.overwrite ? 'delete' : 'write',
    );
    if (!access.ok) return refuse(c, finishing, access, target);
    // endregion

    // TODO: head() the object and compare it with upload.expected_size and
    //       upload.content_type; on a match, record it in one transaction with
    //       finishing.success(); on a mismatch, delete the object and answer 422
    return notImplemented(c);
});
// endregion
