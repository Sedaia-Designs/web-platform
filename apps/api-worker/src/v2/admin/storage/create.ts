// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import { InvalidAttempt } from '~/v2/admin/lib';
import { storageAudit } from './audit';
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
 * also needs a danger confirmation (`requireDangerConfirmed`): a public file's old copies
 * stay cached, so it's destructive. The guard is conditional on the body, so the
 * handler applies it after reading `overwrite`, not as route middleware.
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
create.post('/', async (c) => {
    // A body that isn't a JSON object counts as having no fields; the schema
    // validation that replaces this rejects it.
    const body: unknown = await c.req.json().catch(() => null);
    const { overwrite } = (
        typeof body === 'object' && body !== null ? body : {}
    ) as { overwrite?: unknown };
    const audit = await storageAudit(
        c,
        overwrite === true ? 'storage.overwrite' : 'storage.upload',
    );

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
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
    const audit = await storageAudit(c, 'storage.upload');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
});
// endregion
