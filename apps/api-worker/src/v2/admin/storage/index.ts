// region Imports
import { createRouter } from '~/lib/router.ts';
import { requireSession } from '~/v2/admin/lib';
import { analytics } from './analytics';
import { create } from './create';
import { grants } from './grants';
import { manage } from './manage';
import { read } from './read';
// endregion

// region Create Routers
/**
 * File management for the R2 bucket (`ASSETS_BUCKET`), under `/v2/admin/storage`. See
 * .scratchbook/archive/docs/plans/storage-access-plan.md.
 *
 * Every file is public on `assets.sedaia-designs.org`, so these permissions control
 * management and visibility in the panel, not downloads. R2 has no per-user
 * permissions, so the Worker enforces them all, through `access.ts`.
 *
 * - `GET /roots`, `GET /list`, `GET /object`: browsing (read.ts)
 * - `POST /uploads`, `POST /uploads/{id}/finish`: presigned uploads (create.ts)
 * - `POST /move`, `DELETE /object`: changing existing files (manage.ts)
 * - `GET /grants`, `PUT /grants`, `DELETE /grants/{id}`: folder access (grants.ts)
 * - `GET /usage`, `GET /analytics`: usage and bucket metrics (analytics.ts)
 */
export const storage = createRouter();

storage.use('*', requireSession());
// endregion

// region Routes
storage.route('/', read);
storage.route('/', manage);
storage.route('/', analytics);
storage.route('/uploads', create);
storage.route('/grants', grants);
// endregion
