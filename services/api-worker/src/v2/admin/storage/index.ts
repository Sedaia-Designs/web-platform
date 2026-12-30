// region Imports
import { createRouter } from '~/lib/router.ts';
import { STORAGE_DRAFT_ROUTES } from '~/v2/admin/constants.ts';
import { requireSession } from '~/v2/admin/lib';
import { analytics } from './analytics';
import { create } from './create';
import { grants } from './grants';
import { manage } from './manage';
import { read } from './read';
import { roots } from './roots';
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
 * - `GET /roots`: the folders a user can open (roots.ts)
 * - `GET /grants`, `PUT /grants`, `DELETE /grants/{id}`: folder access (grants.ts)
 *
 * Only with `STORAGE_DRAFT_ROUTES`, until their work is written (they answer 501 after their
 * checks):
 *
 * - `GET /list`, `GET /object`: browsing (read.ts)
 * - `POST /uploads`, `POST /uploads/{id}/finish`: presigned uploads (create.ts)
 * - `POST /move`, `DELETE /object`: changing existing files (manage.ts)
 * - `GET /usage`, `GET /analytics`: usage and bucket metrics (analytics.ts)
 */
export const storage = createRouter();

storage.use('*', requireSession());
// endregion

// region Routes
storage.route('/', roots);
storage.route('/grants', grants);
if (STORAGE_DRAFT_ROUTES) {
    storage.route('/', read);
    storage.route('/', manage);
    storage.route('/', analytics);
    storage.route('/uploads', create);
}
// endregion
