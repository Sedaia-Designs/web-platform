// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import { storageAudit } from './audit';
import { InvalidAttempt, requireDangerConfirmed } from '~/v2/admin/lib';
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
manage.post('/move', async (c) => {
    const audit = await storageAudit(c, 'storage.move');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
});
// endregion

// region DELETE /object
/**
 * `DELETE /object?key=`: delete one file.
 *
 * Needs: `delete` on the key, and a danger confirmation (`requireDangerConfirmed`, the
 * single-use password check from migration 018). The confirmation is consumed before the
 * access check, so a refused request uses it up too.
 *
 * Deletes the object from R2 and its `admin.storage_objects` row (if any), writes the
 * audit entry (`storage.delete`, with bucket and key), and purges its URL. Answers 204.
 * A key R2 doesn't have answers 404.
 *
 * Audit: `storage.delete`: `success`, `failure` for a missing key, `denied` for
 * missing access. A missing confirmation is refused by the guard before this runs.
 */
manage.delete('/object', requireDangerConfirmed(), async (c) => {
    const audit = await storageAudit(c, 'storage.delete');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
});
// endregion
