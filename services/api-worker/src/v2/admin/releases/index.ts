import { createRouter } from '~/lib/router.ts';
import { requireSession } from '~/v2/admin/lib';
import { HTTPException } from 'hono/http-exception';
import { ApiException } from '~/lib/errors.ts';
import { errorHandler } from '~/lib/error-handler.ts';
import { requestAudits } from './audit';
import { builds } from './builds';
import { deletion } from './delete';
import { listingRoutes } from './listings/routes';
import { projects } from './projects';
import { publish } from './publish';
import { release } from './release';
import { releaseBodyLimit } from './request';
import { uploads } from './uploads';

/**
 * Release management for downloadable projects, under `/v2/admin/releases`. See
 * .scratchbook/release-management-plan.md.
 *
 * - `/projects`: projects and their branches (projects.ts), and who manages each
 *   (managers/routes.ts)
 * - `/projects/{slug}/releases` and `/{id}`: releases, their changelog, notes and labels
 *   (release.ts)
 * - `/platforms` and `/projects/{slug}/listings`: marketplace listings (listings/routes.ts)
 * - `/{id}/builds`: a release's builds and their order (builds.ts), and their files (uploads.ts)
 * - `/{id}/publish`, `/{id}/unschedule` and `/{id}/builds/{buildId}/publish`: publishing
 *   (publish.ts)
 * - `DELETE /{id}`, `/{id}/restore` and the same under `/{id}/builds/{buildId}`: deletion
 *   (delete.ts); the cron trigger removes what's due (cleanup.ts)
 *
 * Reads are open to any session. Every write on a release, build, upload, publish, deletion or
 * listing needs manage on the release's project (root and sudoers always; a user only with a row
 * in `admin.release_project_managers`): a non-manager is answered 403 `Forbidden` and audited as
 * `denied`, after a 404 for a release or project that doesn't exist (managers/guard.ts). Creating
 * and editing projects stays sudoer-only, and so does changing who manages a project.
 *
 * Every route needs a session; bodies over `RELEASE_BODY_MAX_BYTES` are answered 413, and
 * refusals take the `{ code, message }` shape. Any other throw in a route that set up its audit
 * is audited as `internal`, with the message, before the usual 500.
 */
export const releases = createRouter();

releases.use('*', requireSession());
releases.use('*', releaseBodyLimit);

releases.onError(async (error, c) => {
    const audit = requestAudits.get(c);
    if (
        audit &&
        !(error instanceof HTTPException) &&
        !(error instanceof ApiException)
    ) {
        try {
            await audit.record('failure', {
                reason: 'internal',
                id: c.req.param('id'),
                message: error instanceof Error ? error.message : String(error),
            });
        } catch (auditError) {
            console.error(
                'Could not audit a releases route failure',
                auditError,
            );
        }
    }
    return errorHandler(error, c);
});

// Registered before release.ts's `/:id`, which would otherwise answer 404 for "projects"
releases.route('/projects', projects);
releases.route('/', builds);
releases.route('/', uploads);
releases.route('/', publish);
releases.route('/', deletion);
// Before release.ts's `/:id`, which would answer 404 for "platforms"
releases.route('/', listingRoutes);
releases.route('/', release);
