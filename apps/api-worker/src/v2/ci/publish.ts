import { createRouter } from '~/lib/router.ts';
import { notFound, parse, purgeCatalog } from '~/v2/admin/releases/request';
import { refusedResponse } from '~/v2/admin/releases/respond';
import { releaseId } from '~/v2/admin/releases/schemas';
import { publishRelease } from '~/v2/admin/releases/service';
import { getRelease } from '~/v2/admin/releases/sql';
import type { ReleaseResponse } from '~/v2/admin/releases/types';
import { ciRequest } from './context';
import { requireApiKey } from './lib';
import { ownedRelease } from './sql';

/**
 * `POST /v2/ci/releases/{id}/publish`: publishes the key's own draft today once every build is
 * verified, as the panel does, and purges the project's public catalog. No body, and never any
 * labels. Needs a `publish` key. Audited as `release.publish`.
 */
export const publish = createRouter();

publish.post('/releases/:id/publish', requireApiKey('publish'), async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const request = await ciRequest(c, 'release.publish');
    if (request instanceof Response) return request;
    const { key, ctx } = request;
    if (!(await ownedRelease(ctx.db, id.data, key))) return notFound(c);
    const release = await getRelease(ctx.db, id.data);
    if (!release) return notFound(c);

    const outcome = await publishRelease(ctx, id.data, {
        updatedAt: release.updatedAt,
        date: null,
        labels: [],
    });
    if (!outcome.ok) return refusedResponse(c, outcome);
    await purgeCatalog(
        c,
        outcome.release.projectSlug,
        id.data,
        outcome.purge,
        ctx.auditFor,
    );
    return c.json<ReleaseResponse>(outcome.release);
});
