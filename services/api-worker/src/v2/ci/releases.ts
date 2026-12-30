import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import { createRouter } from '~/lib/router.ts';
import { useAdminDatabase } from '~/v2/admin/lib';
import {
    badRequest,
    notFound,
    parse,
    readJson,
} from '~/v2/admin/releases/request';
import { refusedResponse } from '~/v2/admin/releases/respond';
import { releaseId } from '~/v2/admin/releases/schemas';
import { createDraft, type ReleaseContext } from '~/v2/admin/releases/service';
import { getProject, getRelease } from '~/v2/admin/releases/sql';
import type { ReleaseResponse } from '~/v2/admin/releases/types';
import { normalizeVersion } from '~/v2/admin/releases/versions';
import { branchRefusal, ciError, ciRequest } from './context';
import { requireApiKey } from './lib';
import {
    idempotencyKey,
    manifestCreate,
    manifestReplace,
    type ManifestBuild,
} from './schemas';
import { carriedFields, findReleaseAt, ownedRelease } from './sql';
import { changesBuilds, planBuildSync, replaceDraft } from './sync';
import type { CiReleaseResponse } from './types';
import { startUploads } from './uploads';

/**
 * The key's releases, under `/v2/ci/releases`. A key acts only on releases of its own project
 * that it created; any other `{id}` (another project's, a person's, another key's, or none) is
 * answered 404 `not_found`.
 *
 * - `POST /` with a manifest `{ branch, version, changelog, notes?, builds: [{ name, fileName,
 *   size, contentType, sha256 }] }` and a required `Idempotency-Key` header: creates the draft
 *   with its builds and answers 201 with an upload for each. The branch must be in the key's
 *   `branches` unless that is empty (403 `branch_not_allowed`). The release is identified by
 *   (project, branch, version): this key's own draft is answered again (200), its builds made
 *   to match the manifest as `PUT` does and an upload for each without a verified file; any
 *   other release there, or this key's once published or scheduled, is 409 `release_exists`.
 *   The new draft takes its product name and license, and its builds' labels, from the
 *   branch's newest release. Audited as `release.create`, with the idempotency key.
 * - `PUT /{id}` with `{ changelog, notes?, builds }`: replaces the draft's changelog, notes and
 *   builds, matching builds by name. Answers 200 as above. Audited as `release.update`.
 * - `GET /{id}`: the release, in any state.
 */
export const releases = createRouter();

releases.post('/releases', requireApiKey('draft'), async (c) => {
    const request = await ciRequest(c, 'release.create');
    if (request instanceof Response) return request;
    const { key, slug, ctx } = request;
    const { db, audit } = ctx;

    const header = parse(idempotencyKey, c.req.header('Idempotency-Key'));
    if (!header.ok) {
        return badRequest(c, audit, `Idempotency-Key: ${header.message}`);
    }
    const body = parse(manifestCreate, await readJson(c));
    if (!body.ok) return badRequest(c, audit, body.message);
    const manifest = body.data;
    const details = { idempotencyKey: header.data };

    const denied = await branchRefusal(c, audit, key, manifest.branch, details);
    if (denied) return denied;

    const project = await getProject(db, slug);
    if (!project) return notFound(c);
    const branch = project.branches.find((b) => b.key === manifest.branch);
    if (!branch) {
        return badRequest(
            c,
            audit,
            `branch: No branch is named ${manifest.branch}`,
            details,
        );
    }
    const version = normalizeVersion(manifest.version, branch.prefix);
    if (!version.ok) {
        return badRequest(c, audit, `version: ${version.message}`, details);
    }
    const carried = await carriedFields(db, project.id, manifest.branch);

    const existing = await findReleaseAt(
        db,
        project.id,
        manifest.branch,
        version.version,
    );
    if (!existing) {
        const created = await createDraft(
            ctx,
            slug,
            {
                branchKey: manifest.branch,
                version: manifest.version,
                productName: carried.productName,
                requires: null,
                license: carried.license,
                changelog: manifest.changelog,
                notes: manifest.notes,
                builds: manifest.builds.map((b) => ({
                    buildKey: b.name,
                    label: carried.labels[b.name] ?? b.name,
                    notes: null,
                    fileName: b.fileName,
                })),
            },
            details,
        );
        if (!created.ok) return refusedResponse(c, created);
        return answer(c, ctx, created.release.id, manifest.builds, 201);
    }

    const draft =
        existing.createdByApiKey === key.id
            ? await getRelease(db, existing.id)
            : null;
    if (draft?.state !== 'draft') {
        const message = 'A release with this version already exists';
        await audit.record('failure', {
            reason: 'release_exists',
            message,
            branch: manifest.branch,
            version: version.version,
            ...details,
        });
        return ciError(c, 409, 'release_exists', message);
    }

    // The idempotent retry: the draft is answered again, its builds matching the manifest
    const resumed = { id: draft.id, resumed: true, ...details };
    if (changesBuilds(planBuildSync(draft.builds, manifest.builds))) {
        const replaced = await replaceDraft(
            { ...ctx, audit: await ctx.auditFor('release.update') },
            draft.id,
            { builds: manifest.builds, labels: carried.labels },
            resumed,
        );
        if (!replaced.ok) return refusedResponse(c, replaced);
    } else {
        await audit.success(resumed);
    }
    return answer(c, ctx, draft.id, manifest.builds, 200);
});

releases.put('/releases/:id', requireApiKey('draft'), async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const request = await ciRequest(c, 'release.update');
    if (request instanceof Response) return request;
    const { key, ctx } = request;
    if (!(await ownedRelease(ctx.db, id.data, key))) return notFound(c);

    const details = { id: id.data };
    const body = parse(manifestReplace, await readJson(c));
    if (!body.ok) return badRequest(c, ctx.audit, body.message, details);
    const { changelog, notes, builds } = body.data;

    const release = await getRelease(ctx.db, id.data);
    if (!release) return notFound(c);
    const carried = await carriedFields(
        ctx.db,
        key.projectId,
        release.branchKey,
    );
    const replaced = await replaceDraft(
        ctx,
        id.data,
        { texts: { changelog, notes }, builds, labels: carried.labels },
        details,
    );
    if (!replaced.ok) return refusedResponse(c, replaced);
    return answer(c, ctx, id.data, builds, 200);
});

releases.get('/releases/:id', requireApiKey('draft'), async (c) => {
    const id = parse(releaseId, c.req.param('id'));
    if (!id.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    if (!(await ownedRelease(db, id.data, c.get('apiKey')!))) {
        return notFound(c);
    }
    const release = await getRelease(db, id.data);
    if (!release) return notFound(c);
    return c.json<ReleaseResponse>(release);
});

/** Starts the uploads a release still needs and answers it with them. */
async function answer(
    c: Context<AppEnv>,
    ctx: ReleaseContext,
    id: string,
    manifest: readonly ManifestBuild[],
    status: 200 | 201,
): Promise<Response> {
    const draft = (await getRelease(ctx.db, id))!;
    const started = await startUploads(ctx, draft, manifest);
    if (!started.ok) return refusedResponse(c, started);
    return c.json<CiReleaseResponse>(
        { release: (await getRelease(ctx.db, id))!, uploads: started.uploads },
        status,
    );
}
