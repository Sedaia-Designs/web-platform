import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import { useAdminDatabase, type Audit } from '~/v2/admin/lib';
import { releaseAudit } from './audit';
import { releaseError } from './errors';
import type { Refused, ReleaseContext } from './service';

/**
 * The service's context for a request signed in with an admin session. Call it after
 * `requireSession()`.
 */
export async function userContext(
    c: Context<AppEnv>,
    audit: Audit,
): Promise<ReleaseContext> {
    const { session } = c.get('adminSession')!;
    return {
        db: await useAdminDatabase(c),
        env: c.env,
        audit,
        actor: { kind: 'user', session },
        auditFor: (action) => releaseAudit(c, action),
    };
}

/** Answers a service {@link Refused}, which the service has already audited. */
export function refusedResponse(
    c: Context<AppEnv>,
    refused: Refused,
): Response {
    return releaseError(
        c,
        refused.status,
        refused.code,
        refused.message,
        refused.extra,
    );
}
