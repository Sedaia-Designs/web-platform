import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from '~/env.ts';
import { useAdminDatabase, type Audit } from '~/v2/admin/lib';
import { keyReleaseAudit, type ReleaseAction } from '~/v2/admin/releases/audit';
import { notFound } from '~/v2/admin/releases/request';
import type { ReleaseContext } from '~/v2/admin/releases/service';
import { getProjectSlug, type VerifiedApiKey } from './lib';
import type { CiErrorCode, CiErrorResponse } from './types';

/** Answers a refused CI request in the `{ code, message }` shape. */
export function ciError(
    c: Context<AppEnv>,
    status: ContentfulStatusCode,
    code: CiErrorCode,
    message: string,
): Response {
    return c.json<CiErrorResponse>({ code, message }, status);
}

/** The service's context for a request made with a verified key, and what it was built from. */
export interface CiRequest {
    key: VerifiedApiKey;
    /** The key's project slug. */
    slug: string;
    ctx: ReleaseContext;
}

/**
 * Sets up a CI request that writes: the key from `requireApiKey`, its project's slug, and a
 * service context whose audit (and `auditFor`) record under the key.
 *
 * @param action The action the request's own audit entries carry.
 * @return The request, or the 404 for a key whose project is gone.
 */
export async function ciRequest(
    c: Context<AppEnv>,
    action: ReleaseAction,
): Promise<CiRequest | Response> {
    const key = c.get('apiKey')!;
    const db = await useAdminDatabase(c);
    const slug = await getProjectSlug(db, key.projectId);
    if (slug === null) return notFound(c);
    const auditFor = (next: ReleaseAction): Promise<Audit> =>
        keyReleaseAudit(c, next, key, slug);
    return {
        key,
        slug,
        ctx: {
            db,
            env: c.env,
            audit: await auditFor(action),
            actor: { kind: 'key', key },
            auditFor,
        },
    };
}

/**
 * Refuses a branch the key may not write: 403 `branch_not_allowed`, recorded as a `failure`.
 *
 * @return The answer, or `null` when the key allows the branch (an empty list allows all).
 */
export async function branchRefusal(
    c: Context<AppEnv>,
    audit: Audit,
    key: VerifiedApiKey,
    branch: string,
    details: Record<string, unknown>,
): Promise<Response | null> {
    if (key.branches.length === 0 || key.branches.includes(branch)) return null;
    const message = `This key can't write the ${branch} branch`;
    await audit.record('failure', {
        reason: 'branch_not_allowed',
        message,
        branch,
        allowed: key.branches,
        ...details,
    });
    return ciError(c, 403, 'branch_not_allowed', message);
}
