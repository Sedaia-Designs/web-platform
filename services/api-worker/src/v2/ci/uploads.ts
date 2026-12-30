import { createRouter } from '~/lib/router.ts';
import {
    badRequest,
    notFound,
    parse,
    readJson,
} from '~/v2/admin/releases/request';
import { refusedResponse } from '~/v2/admin/releases/respond';
import { buildId, releaseId, uploadFinish } from '~/v2/admin/releases/schemas';
import {
    finishUpload,
    startUpload,
    type Outcome,
    type ReleaseContext,
} from '~/v2/admin/releases/service';
import type { ReleaseResponse } from '~/v2/admin/releases/types';
import { ciRequest } from './context';
import { requireApiKey } from './lib';
import type { ManifestBuild } from './schemas';
import { ownedRelease } from './sql';
import type { CiUpload } from './types';

/**
 * Build files under `/v2/ci/releases/{id}`:
 *
 * - `POST /{id}/builds/{buildId}/upload/finish` with `{ uploadId }`: checks the file the
 *   workflow `PUT` to the upload's URL (size, then SHA-256) and records it, with the same checks
 *   as the panel. Answers the release. Audited as `release_build.upload`.
 */
export const uploads = createRouter();

/**
 * Starts an upload for each build of a release that has no verified file, from the manifest's
 * declared size, type and hash, each audited as `release_build.upload`.
 *
 * @return The uploads, in the release's build order, or the refusal.
 */
export async function startUploads(
    ctx: ReleaseContext,
    release: Pick<ReleaseResponse, 'id' | 'builds'>,
    manifest: readonly ManifestBuild[],
): Promise<Outcome<{ uploads: CiUpload[] }>> {
    const started: CiUpload[] = [];
    const uploadCtx = {
        ...ctx,
        audit: await ctx.auditFor('release_build.upload'),
    };
    for (const build of release.builds) {
        if (build.uploaded) continue;
        const wanted = manifest.find((b) => b.name === build.buildKey);
        if (!wanted) continue;
        const outcome = await startUpload(
            uploadCtx,
            release.id,
            build.id,
            {
                size: wanted.size,
                contentType: wanted.contentType,
                sha256: wanted.sha256,
            },
            { id: release.id, buildId: build.id, stage: 'started' },
        );
        if (!outcome.ok) return outcome;
        const { upload } = outcome.answer;
        started.push({
            buildId: build.id,
            name: build.buildKey,
            uploadId: upload.id,
            url: upload.url,
            method: upload.method,
            headers: upload.headers,
            expiresAt: upload.expiresAt,
        });
    }
    return { ok: true, uploads: started };
}

uploads.post(
    '/releases/:id/builds/:buildId/upload/finish',
    requireApiKey('draft'),
    async (c) => {
        const id = parse(releaseId, c.req.param('id'));
        const build = parse(buildId, c.req.param('buildId'));
        if (!id.ok || !build.ok) return notFound(c);

        const request = await ciRequest(c, 'release_build.upload');
        if (request instanceof Response) return request;
        const { key, ctx } = request;
        if (!(await ownedRelease(ctx.db, id.data, key))) return notFound(c);

        const details = {
            id: id.data,
            buildId: build.data,
            stage: 'finished',
        };
        const body = parse(uploadFinish, await readJson(c));
        if (!body.ok) return badRequest(c, ctx.audit, body.message, details);
        const { uploadId } = body.data;

        const outcome = await finishUpload(ctx, id.data, build.data, uploadId, {
            ...details,
            uploadId,
        });
        if (!outcome.ok) return refusedResponse(c, outcome);
        return c.json<ReleaseResponse>(outcome.release);
    },
);
