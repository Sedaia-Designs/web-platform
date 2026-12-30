// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import { checkAccess } from './access';
import { storageAudit } from './audit';
import {
    badRequest,
    notImplemented,
    openStorageRequest,
    parse,
    readJson,
    refuse,
    storageBodyLimit,
    useConfirmation,
} from './request';
import { moveBody, objectQuery } from './schemas';
// endregion

/**
 * Changing existing files, under `/v2/admin/storage`: moving and deleting.
 *
 * After every move or delete, purge the affected URLs on `assets.sedaia-designs.org`
 * through the Cloudflare API, with a zone token limited to Cache Purge (the Worker
 * secret `CLOUDFLARE_PURGE_TOKEN`). A failed purge doesn't undo the change.
 *
 * Keys are normalized and checked through `access.ts`, as for the read routes. A key
 * the user can't `read` answers 404, and each refusal is audit-logged as `denied`.
 */
export const manage = createRouter();

// region POST /move
/**
 * `POST /move`: move a file. R2 has no rename, so this copies, then deletes.
 *
 * Body: `{ from, to, overwrite }`.
 *
 * Needs both ends checked: `delete` on `from`, and `write` on `to` (`delete` when it
 * overwrites an existing file). A destination that exists without `overwrite` answers
 * 409.
 *
 * Copies the object to `to` (streaming `get()` into `put()`, keeping its content type),
 * then deletes `from`. Moves the `admin.storage_objects` row to the new key in the same
 * transaction as the audit entry (`storage.move`, with bucket, both keys and whether it
 * overwrote). Purges both URLs. Answers the new file's details.
 *
 * Audit: `storage.move`: `success` in the transaction, `failure` for a missing source or
 * a taken destination, `denied` for missing access on either end.
 */
manage.post('/move', storageBodyLimit, async (c) => {
    // region Request
    const { grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.move');

    const body = parse(moveBody, await readJson(c));
    if (!body.ok) return badRequest(c, body.message, audit);
    const { bucket, from, to, overwrite } = body.data;
    const target = { bucket, from, to, overwrite };
    // endregion

    // region Access
    // Both ends: delete on the source, write (or delete, to overwrite) on the target
    const source = checkAccess(grants, bucket, from, 'delete');
    if (!source.ok) return refuse(c, audit, source, { ...target, end: 'from' });

    const destination = checkAccess(
        grants,
        bucket,
        to,
        overwrite ? 'delete' : 'write',
    );
    if (!destination.ok)
        return refuse(c, audit, destination, { ...target, end: 'to' });
    // endregion

    // TODO: 404 for a missing source, 409 for a taken destination without
    //       overwrite; copy, delete, move the storage_objects row with
    //       audit.success() in one transaction, then purge both URLs
    return notImplemented(c);
});
// endregion

// region DELETE /object
/**
 * `DELETE /object?key=`: delete one file.
 *
 * Needs: `delete` on the key, and a danger confirmation (`/auth/check`, the
 * single-use password check from migration 016). The confirmation is used up only after
 * the access check passes, so a refused request leaves it for the next try.
 *
 * Deletes the object from R2 and its `admin.storage_objects` row (if any), writes the
 * audit entry (`storage.delete`, with bucket and key), and purges its URL. Answers 204.
 * A key R2 doesn't have answers 404.
 *
 * Audit: `storage.delete`: `success`, `failure` for a missing key, `denied` for
 * missing access or a missing confirmation.
 */
manage.delete('/object', async (c) => {
    // region Request
    const request = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.delete');

    const query = parse(objectQuery, c.req.query());
    if (!query.ok) return badRequest(c, query.message, audit);
    const { bucket, key } = query.data;
    // endregion

    // region Access
    const access = checkAccess(request.grants, bucket, key, 'delete');
    if (!access.ok) return refuse(c, audit, access, { bucket, key });

    const unconfirmed = await useConfirmation(c, request, audit, {
        bucket,
        key,
    });
    if (unconfirmed) return unconfirmed;
    // endregion

    // TODO: 404 for a missing key; delete the object and its storage_objects row
    //       with audit.success(), then purge its URL
    return notImplemented(c);
});
// endregion
