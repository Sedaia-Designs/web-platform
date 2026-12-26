// Mounted by storage/index.ts, which applies requireSession().
import { createRouter } from '~/lib/router.ts';
import type { StorageGrant } from './access';
import { openStorageRequest } from './request';

/** The folders a user can open, under `/v2/admin/storage`. */
export const roots = createRouter();

// Local until the panel consumes it; then it moves to @sedaia/types.
/** `GET /roots` */
interface RootsResponse {
    roots: StorageGrant[];
}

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
roots.get('/roots', async (c) => {
    const { grants } = await openStorageRequest(c);
    const sorted = [...grants].sort(
        (a, b) =>
            a.bucket.localeCompare(b.bucket) ||
            a.prefix.localeCompare(b.prefix),
    );

    return c.json<RootsResponse>({ roots: sorted });
});
// endregion
