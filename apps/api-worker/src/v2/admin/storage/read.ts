// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import { InvalidAttempt } from '~/v2/admin/lib';
import { storageAudit } from './audit';
// endregion

/**
 * Browsing the bucket, under `/v2/admin/storage`: the folders a user can open, their
 * contents, and one file's details. Every check goes through `access.ts`.
 *
 * Keys and folders are normalized before anything else: reject a leading `/`, `.` or
 * `..` segments, empty segments, backslashes, control characters, and anything that
 * changes under Unicode NFC normalization. Folders always end in `/`, so `users/al/`
 * never matches `users/alice/`.
 *
 * A key the user can't `read` answers 404, never 403, so the panel doesn't reveal that
 * other users' files exist. Each refusal is audit-logged with result `denied`.
 */
export const read = createRouter();

// region GET /roots
/**
 * `GET /roots`: the folders this user can open, from their grants' prefixes.
 *
 * Needs: a session only.
 *
 * Answers `{ roots: { bucket, prefix, level }[] }` from `resolveGrants(db, session)`.
 * Root gets one entry for `''` (the bucket root) at `manage`. A user with no grants
 * gets an empty list, not a 404. The panel's file browser starts here.
 *
 * Audit: None: it only reads the caller's own grants and can't be refused.
 */
read.get('/roots', (c) =>
    c.json<ErrorResponse>({ error: 'Not implemented' }, 501),
);
// endregion

// region GET /list
/**
 * `GET /list?prefix=&cursor=`: folders and files directly under a prefix, paged.
 *
 * Needs: `read` on the prefix, or the prefix being an ancestor of one of the user's
 * grants.
 *
 * - **A grant covers the prefix:** list R2 (`ASSETS_BUCKET`) with `prefix` and
 *   `delimiter: '/'`, paging with R2's `cursor`. Answers the subfolders
 *   (`delimitedPrefixes`), the files (key, size, ETag, uploaded), and the next cursor
 *   if R2 reported `truncated`.
 * - **The prefix is only an ancestor of their grants** (say `users/` when they hold
 *   `users/alice/`): don't call R2. Answer made-up folder entries leading to their
 *   grants, so the browser can navigate there without seeing anyone else's folders.
 * - **Neither:** 404.
 *
 * Files put in the bucket outside the panel (by hand, or by CI) list too: the browser
 * reads R2 directly, not `storage_objects`.
 *
 * Audit: `storage.list`, `denied` only (with bucket and prefix).
 */
read.get('/list', async (c) => {
    const audit = await storageAudit(c, 'storage.list');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
});
// endregion

// region GET /object
/**
 * `GET /object?key=`: one file's details.
 *
 * Needs: `read` on the key; 404 otherwise, and for a key R2 doesn't have.
 *
 * `head()`s the object through `ASSETS_BUCKET` and answers its size, ETag, content type
 * and upload time, plus its public URL on `assets.sedaia-designs.org`. When the file has
 * an `admin.storage_objects` row, also answers who uploaded it through the panel; files
 * added outside the panel have no uploader.
 *
 * Audit: `storage.view`, `denied` only (with bucket and key).
 */
read.get('/object', async (c) => {
    const audit = await storageAudit(c, 'storage.view');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
});
// endregion
