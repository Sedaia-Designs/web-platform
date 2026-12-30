// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import { STORAGE_BUCKET } from '~/v2/admin/constants.ts';
import { InvalidAttempt } from '~/v2/admin/lib';
import { checkAccess } from './access';
import { storageAudit } from './audit';
import {
    badRequest,
    notImplemented,
    openStorageRequest,
    parse,
    refuse,
} from './request';
import { analyticsQuery, usageQuery } from './schemas';
import { getStorageUser } from './sql';
// endregion

/**
 * Usage and analytics, under `/v2/admin/storage`. Cloudflare's R2 analytics only break
 * figures down by bucket, so per-user and per-folder figures come from our own
 * `admin.storage_objects` rows. Files added outside the panel have no row and don't
 * count towards anyone's usage.
 */
export const analytics = createRouter();

// region GET /usage
/**
 * `GET /usage?username=&prefix=`: bytes stored and file count.
 *
 * Needs: a session for the caller's own usage; `manage` on the folder to see another
 * user's usage, or a folder's total.
 *
 * Sums `size_bytes` and counts rows in `admin.storage_objects`, by `uploaded_by` or by
 * key prefix. Answers `{ bytes, files }`.
 *
 * Audit: `storage.usage`, `denied` only (with the user or prefix asked for).
 */
analytics.get('/usage', async (c) => {
    // region Request
    const query = parse(usageQuery, c.req.query());
    if (!query.ok) return badRequest(c, query.message);
    const { bucket, username, prefix } = query.data;

    const { session, db, grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.usage');
    // endregion

    // region Access
    // A folder's total needs manage on that folder
    if (prefix !== undefined) {
        const access = checkAccess(grants, bucket, prefix, 'manage');
        if (!access.ok)
            return refuse(c, audit, access, { bucket, prefix, username });
    }

    // Another user's usage is for whoever manages accounts: sudoers and root
    const otherUser = username !== undefined && username !== session.username;
    if (otherUser && session.role === 'user') {
        return audit.fail('denied', new InvalidAttempt(c, 'Not found', 404), {
            reason: 'other_user_usage',
            username,
        });
    }
    // endregion

    // region Load User
    const user = otherUser ? await getStorageUser(db, username) : null;
    if (otherUser && !user)
        return c.json<ErrorResponse>({ error: 'Not found' }, 404);
    // endregion

    // TODO: sum size_bytes and count admin.storage_objects rows for
    //       (user?.id ?? session.user_id) unless only a prefix was asked for,
    //       within prefix when given; answer { bytes, files }
    return notImplemented(c);
});
// endregion

// region GET /analytics
/**
 * `GET /analytics?from=&to=`: bucket metrics from Cloudflare.
 *
 * Needs: `manage` on `''` (in practice, root). Anyone else gets 404.
 *
 * Queries `api.cloudflare.com/client/v4/graphql` for the bucket's storage size, object
 * count and operation counts (Class A and B, by status) over the range, with the
 * `CLOUDFLARE_ANALYTICS_TOKEN` secret (Account Analytics: Read; the browser never sees
 * it). Caches the answer for a few minutes per range.
 *
 * Audit: `storage.analytics`: `denied` for anyone without `manage` on `''`,
 * `failure` when the Cloudflare query fails.
 */
analytics.get('/analytics', async (c) => {
    // region Request
    const query = parse(analyticsQuery, c.req.query());
    if (!query.ok) return badRequest(c, query.message);

    const { grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.analytics');
    // endregion

    // region Access
    const access = checkAccess(grants, STORAGE_BUCKET, '', 'manage');
    if (!access.ok)
        return refuse(c, audit, access, { bucket: STORAGE_BUCKET, prefix: '' });
    // endregion

    // TODO: query Cloudflare's GraphQL API for query.data.from to query.data.to
    //       with CLOUDFLARE_ANALYTICS_TOKEN, cached for a few minutes per range;
    //       a failed query records audit.record('failure', ...)
    return notImplemented(c);
});
// endregion
