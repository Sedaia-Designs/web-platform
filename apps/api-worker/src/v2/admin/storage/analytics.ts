// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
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
 */
analytics.get('/usage', (c) =>
    c.json<ErrorResponse>({ error: 'Not implemented' }, 501),
);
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
 */
analytics.get('/analytics', (c) =>
    c.json<ErrorResponse>({ error: 'Not implemented' }, 501),
);
// endregion
