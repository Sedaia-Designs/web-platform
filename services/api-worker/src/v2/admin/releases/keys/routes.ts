// region Imports
import { createRouter } from '~/lib/router.ts';
import { requireElevated, transaction, useAdminDatabase } from '~/v2/admin/lib';
import { ciTarget } from '~/v2/ci/lib/target';
import { mintApiKey } from '~/v2/ci/lib/tokens';
import { releaseAudit } from '../audit';
import { releaseError } from '../errors';
import { guardProject } from '../managers/guard';
import { projectIdBySlug } from '../managers/sql';
import { badRequest, notFound, parse, readJson } from '../request';
import { apiKeyCreate, apiKeyId, projectSlug } from '../schemas';
import type { ApiKeyCreated, ApiKeySetup, ApiKeySummary } from '../types';
import { apiKeySetup } from './setup';
import {
    getKey,
    insertKey,
    listKeys,
    projectBranchKeys,
    revokeKey,
    type ApiKeyData,
} from './sql';
import { apiKeyStatus } from './status';
// endregion

/**
 * The CI key routes under `/v2/admin/releases/projects/{slug}/keys`. All need manage on the
 * project (404 `not_found` for a project that doesn't exist, before 403). Creating and revoking
 * also need a passkey step-up. A key's secret and hash are never listed: the token is in the
 * answer to `POST /` only, and never in an audit entry or a log.
 *
 * - `GET /`: the project's keys as {@link ApiKeySummary}s, newest first.
 * - `POST /`: `{ name, scope, branches?, expiresInDays? }`; makes a key and answers 201 with
 *   `{ key, setup, token }` ({@link ApiKeyCreated}). `branches` must be the project's branch
 *   keys (none: every branch); `expiresInDays` is 1 to 365, 90 by default. 409 `name_taken`
 *   when the project already has a key with the name. Audited as `api_key.create`.
 * - `GET /{id}/setup`: the {@link ApiKeySetup} of the key, without a token.
 * - `POST /{id}/revoke`: revokes the key and answers it. Idempotent: an already revoked key is
 *   answered 200 as it is, audited as a success with `alreadyRevoked: true`. Expired keys can
 *   still be revoked. 404 for an unknown key or one of another project. Audited as
 *   `api_key.revoke`.
 */
export const keyRoutes = createRouter();

/** The key with its status at the time of the request. */
function summarize(key: ApiKeyData): ApiKeySummary {
    return { ...key, status: apiKeyStatus(key) };
}

// region List
keyRoutes.get('/:slug/keys', async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    if (!slug.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    const projectId = await projectIdBySlug(db, slug.data);
    if (projectId === null) return notFound(c);

    const refused = await guardProject(c, null, projectId);
    if (refused) return refused;

    return c.json<ApiKeySummary[]>(
        (await listKeys(db, projectId)).map(summarize),
    );
});
// endregion

// region Create
keyRoutes.post('/:slug/keys', requireElevated(), async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    if (!slug.ok) return notFound(c);

    const audit = await releaseAudit(c, 'api_key.create');
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const projectId = await projectIdBySlug(db, slug.data);
    if (projectId === null) return notFound(c);

    const refused = await guardProject(c, audit, projectId, {
        project: slug.data,
    });
    if (refused) return refused;

    const body = parse(apiKeyCreate, await readJson(c));
    if (!body.ok) {
        return badRequest(c, audit, body.message, { project: slug.data });
    }
    const { name, scope, expiresInDays } = body.data;
    const branches = [...new Set(body.data.branches)];
    const details = { project: slug.data, name, scope, branches };

    const known = await projectBranchKeys(db, projectId);
    const unknown = branches.filter((key) => !known.includes(key));
    if (unknown.length > 0) {
        return badRequest(c, audit, `Unknown branches: ${unknown.join(', ')}`, {
            ...details,
            unknown,
        });
    }

    const { token, lookup, hash } = await mintApiKey();
    const key = await transaction(db, async () => {
        const id = await insertKey(db, {
            projectId,
            name,
            scope,
            branches,
            expiresInDays,
            createdBy: session.user_id,
            lookup,
            hash,
        });
        if (id === null) return null;
        const created = (await getKey(db, projectId, id))!;
        await audit.success({
            ...details,
            keyId: id,
            expiresAt: created.expiresAt,
        });
        return created;
    });
    if (key === null) {
        const message = 'This project already has a key with this name.';
        await audit.record('failure', {
            reason: 'name_taken',
            message,
            ...details,
        });
        return releaseError(c, 409, 'name_taken', message);
    }

    const target = (await ciTarget(db, projectId, branches))!;
    return c.json<ApiKeyCreated>(
        {
            key: summarize(key),
            setup: apiKeySetup(c.env.PUBLIC_API_ORIGIN, target),
            token,
        },
        201,
    );
});
// endregion

// region Setup
keyRoutes.get('/:slug/keys/:id/setup', async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    const id = parse(apiKeyId, c.req.param('id'));
    if (!slug.ok) return notFound(c);

    const db = await useAdminDatabase(c);
    const projectId = await projectIdBySlug(db, slug.data);
    if (projectId === null) return notFound(c);

    const refused = await guardProject(c, null, projectId);
    if (refused) return refused;
    if (!id.ok) return notFound(c);

    const key = await getKey(db, projectId, id.data);
    if (key === null) return notFound(c);

    const target = (await ciTarget(db, projectId, key.branches))!;
    return c.json<ApiKeySetup>(apiKeySetup(c.env.PUBLIC_API_ORIGIN, target));
});
// endregion

// region Revoke
keyRoutes.post('/:slug/keys/:id/revoke', requireElevated(), async (c) => {
    const slug = parse(projectSlug, c.req.param('slug'));
    const id = parse(apiKeyId, c.req.param('id'));
    if (!slug.ok) return notFound(c);

    const audit = await releaseAudit(c, 'api_key.revoke');
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const projectId = await projectIdBySlug(db, slug.data);
    if (projectId === null) return notFound(c);

    const refused = await guardProject(c, audit, projectId, {
        project: slug.data,
    });
    if (refused) return refused;
    if (!id.ok) return notFound(c);

    const existing = await getKey(db, projectId, id.data);
    if (existing === null) return notFound(c);

    await transaction(db, async () => {
        const now = await revokeKey(db, projectId, id.data, session.user_id);
        await audit.success({
            project: slug.data,
            keyId: id.data,
            name: existing.name,
            ...(!now && { alreadyRevoked: true }),
        });
        return now;
    });
    const key = await getKey(db, projectId, id.data);
    return key === null ? notFound(c) : c.json<ApiKeySummary>(summarize(key));
});
// endregion
