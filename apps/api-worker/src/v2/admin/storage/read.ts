// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import {
    ancestorFolders,
    checkAccess,
    type StorageGrant,
    type StorageLevel,
} from './access';
import { storageAudit } from './audit';
import {
    badRequest,
    notImplemented,
    openStorageRequest,
    parse,
    refuse,
} from './request';
import { listQuery, objectQuery } from './schemas';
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

// region Responses
// Local until the panel consumes them; then they move to @sedaia/types.
/** `GET /roots` */
interface RootsResponse {
    roots: StorageGrant[];
}

/** `GET /list` */
interface ListResponse {
    bucket: string;
    prefix: string;
    /** The caller's level here, or `null` in a folder that only leads to their grants. */
    level: StorageLevel | null;
    /** Child folders, each ending in `/`. */
    folders: string[];
    files: { key: string; size: number; etag: string; uploaded: string }[];
    /** Pass back as `cursor` for the next page; `null` on the last. */
    cursor: string | null;
}
// endregion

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
read.get('/roots', async (c) => {
    const { grants } = await openStorageRequest(c);
    const roots = [...grants].sort(
        (a, b) =>
            a.bucket.localeCompare(b.bucket) ||
            a.prefix.localeCompare(b.prefix),
    );

    return c.json<RootsResponse>({ roots });
});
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
    // region Request
    const query = parse(listQuery, c.req.query());
    if (!query.ok) return badRequest(c, query.message);
    const { bucket, prefix } = query.data;

    const { grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.list');
    // endregion

    // region Access
    const access = checkAccess(grants, bucket, prefix, 'read');
    if (!access.ok) {
        // Only an ancestor of the caller's grants: lead them there without R2
        const folders = ancestorFolders(grants, bucket, prefix);
        if (folders.length === 0)
            return refuse(c, audit, access, { bucket, prefix });

        return c.json<ListResponse>({
            bucket,
            prefix,
            level: null,
            folders,
            files: [],
            cursor: null,
        });
    }
    // endregion

    // TODO: list ASSETS_BUCKET with { prefix, delimiter: '/', cursor: query.data.cursor },
    //       and answer its delimitedPrefixes, objects and next cursor with access.level
    return notImplemented(c);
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
    // region Request
    const query = parse(objectQuery, c.req.query());
    if (!query.ok) return badRequest(c, query.message);
    const { bucket, key } = query.data;

    const { grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.view');
    // endregion

    // region Access
    const access = checkAccess(grants, bucket, key, 'read');
    if (!access.ok) return refuse(c, audit, access, { bucket, key });
    // endregion

    // TODO: head() the key through ASSETS_BUCKET (404 when missing), and add the
    //       uploader from its admin.storage_objects row, if any
    return notImplemented(c);
});
// endregion
