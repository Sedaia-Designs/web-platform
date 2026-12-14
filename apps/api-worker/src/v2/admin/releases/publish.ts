// region Imports
import { createRouter } from '~/lib/router.ts';
import { releaseAudit } from './audit';
import { guardRelease } from './managers/guard';
import { badRequest, notFound, parse, purgeCatalog, readJson } from './request';
import { refusedResponse, userContext } from './respond';
import { buildId, releaseId, releasePublish, rowVersion } from './schemas';
import { publishBuild, publishRelease, unscheduleRelease } from './service';
import type { ReleaseResponse } from './types';
// endregion

/**
 * Publishing, under `/v2/admin/releases/{id}`. Saving never publishes; only these routes do, and
 * each needs manage on the release's project (403 `Forbidden` otherwise; see
 * managers/guard.ts). Each answers the release as stored, as a {@link ReleaseResponse}, and
 * purges its project's public catalog.
 *
 * - `POST /{id}/publish` with `{ updatedAt, date?, labels }`: publishes a draft today, or
 *   schedules it for a later `date` (in the catalog's zone). Every build not being deleted needs
 *   a verified upload (409 `not_publishable`, with their keys), and there must be one. Each file
 *   is copied from staging to its CDN path (see `cdnPath`), never over an object already there
 *   (409 `object_exists`, with the paths). A failed copy removes the copies already made and
 *   answers 502 `r2_error`. Then one transaction sets `publish_date`, each build's `cdn_path` and
 *   `published_at`, and the labels, moving exclusive ones; after it the staged files are deleted
 *   (a failure is only logged). 409 `stale_row` when the release changed since `updatedAt`, and
 *   `conflict` once it's published or scheduled, or while another publish of it runs. Audited as
 *   `release.publish`, or `release.schedule` for a later date.
 * - `POST /{id}/unschedule` with `{ updatedAt }`: makes a scheduled release a draft again. Its
 *   files are copied back to staging, the row loses its date, its builds their paths and it its
 *   labels, then the CDN copies are deleted. 409 unless it's scheduled: a live release has no
 *   unpublish (hide or delete it). Audited as `release.unschedule`.
 * - `POST /{id}/builds/{buildId}/publish` with the build's `{ updatedAt }`: publishes one draft
 *   build added to a live release (the beta RC flow), as above for that build only. 409 for a
 *   draft or scheduled release (publish the release itself). Audited as `release_build.publish`.
 */
export const publish = createRouter();

publish.post('/:id/publish', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release.publish');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(releasePublish, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message, { id: id.data });

    const outcome = await publishRelease(
        await userContext(c, audit),
        id.data,
        body.data,
    );
    if (!outcome.ok) return refusedResponse(c, outcome);
    await purgeCatalog(c, outcome.release.projectSlug, id.data, outcome.purge);
    return c.json<ReleaseResponse>(outcome.release);
});

publish.post('/:id/builds/:buildId/publish', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    const build = parse(buildId, c.req.param('buildId'));
    if (!id.ok || !build.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release_build.publish');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(rowVersion, await readJson(c));
    if (!body.ok) {
        return badRequest(c, audit, body.message, {
            id: id.data,
            buildId: build.data,
        });
    }

    const outcome = await publishBuild(
        await userContext(c, audit),
        id.data,
        build.data,
        body.data.updatedAt,
    );
    if (!outcome.ok) return refusedResponse(c, outcome);
    await purgeCatalog(c, outcome.release.projectSlug, id.data, outcome.purge);
    return c.json<ReleaseResponse>(outcome.release);
});

publish.post('/:id/unschedule', async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const audit = await releaseAudit(c, 'release.unschedule');
    const refused = await guardRelease(c, audit, id.data);
    if (refused) return refused;
    const body = parse(rowVersion, await readJson(c));
    if (!body.ok) {
        return badRequest(c, audit, body.message, { id: id.data });
    }

    const outcome = await unscheduleRelease(
        await userContext(c, audit),
        id.data,
        body.data.updatedAt,
    );
    if (!outcome.ok) return refusedResponse(c, outcome);
    await purgeCatalog(c, outcome.release.projectSlug, id.data, outcome.purge);
    return c.json<ReleaseResponse>(outcome.release);
});
