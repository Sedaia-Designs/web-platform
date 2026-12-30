import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '~/env';
import { Audit } from '~/v2/admin/lib/audit';
import { requestMeta, useAdminDatabase } from '~/v2/admin/lib/client';
import { bytesEqual } from '~/v2/admin/lib/timing';
import { hashToken } from '~/v2/admin/lib/tokens';
import { CI_RATE_LIMIT_PERIOD_SECONDS } from './constants';
import { findApiKey, touchApiKey, type ApiKeyRow } from './sql';
import { parseApiKey } from './tokens';

/** What a key may do. `publish` includes everything `draft` does. */
export type ApiKeyScope = ApiKeyRow['scope'];

/** The verified key `requireApiKey` stores in `apiKey`. It never carries the hash. */
export interface VerifiedApiKey {
    id: string;
    projectId: string;
    name: string;
    scope: ApiKeyScope;
    /** Branch keys the key may write; empty means every branch. */
    branches: string[];
    expiresAt: Date;
}

/** Why a check refused. Internal: only the denied audit entry sees it. */
type RefusalReason =
    | 'missing_header'
    | 'malformed'
    | 'unknown_key'
    | 'wrong_secret'
    | 'revoked'
    | 'expired'
    | 'insufficient_scope';

/** A refusal: the reason, and the lookup when the token parsed. */
interface Refusal {
    reason: RefusalReason;
    lookup?: string;
}

const SCOPE_RANK: Record<ApiKeyScope, number> = { draft: 0, publish: 1 };

/** Compared against when no row has the lookup, so that path does similar work. */
const DUMMY_HASH = new Uint8Array(32);

const AUTHORIZATION_PATTERN = /^bearer +(\S+)$/i;

/** The same answer for every refusal, so it never tells an attacker whether a key exists. */
function invalidKey(c: Context<AppEnv>): Response {
    return c.json<ErrorResponse>({ error: 'invalid_key' }, 401);
}

function tooManyRequests(c: Context<AppEnv>): Response {
    c.header('Retry-After', String(CI_RATE_LIMIT_PERIOD_SECONDS));
    return c.json<ErrorResponse>(
        { error: 'Too many requests, try again later' },
        429,
    );
}

/**
 * Checks the request's key against the database.
 *
 * @return The verified row, or why it was refused.
 */
async function verify(
    c: Context<AppEnv>,
    scope: ApiKeyScope,
): Promise<{ row: ApiKeyRow } | Refusal> {
    const header = c.req.header('Authorization');
    if (header === undefined) return { reason: 'missing_header' };

    const bearer = AUTHORIZATION_PATTERN.exec(header);
    const parsed = bearer ? parseApiKey(bearer[1]!) : null;
    if (!parsed) return { reason: 'malformed' };
    const { token, lookup } = parsed;

    const row = await findApiKey(await useAdminDatabase(c), lookup);
    const matches = bytesEqual(
        await hashToken(token),
        row?.secretHash ?? DUMMY_HASH,
    );
    if (!row) return { reason: 'unknown_key', lookup };
    if (!matches) return { reason: 'wrong_secret', lookup };
    if (row.revokedAt) return { reason: 'revoked', lookup };
    if (row.expiresAt.getTime() <= Date.now())
        return { reason: 'expired', lookup };
    if (SCOPE_RANK[row.scope] < SCOPE_RANK[scope])
        return { reason: 'insufficient_scope', lookup };
    return { row };
}

/**
 * Writes the `api_key.denied` entry for an IP over the failure limit, at most once a
 * minute per IP (`CI_KEY_DENIED_AUDIT_LIMIT`). The entry never holds the token, its
 * secret or the Authorization header. A failure to write is logged, never thrown.
 */
async function auditDenied(
    c: Context<AppEnv>,
    refusal: Refusal,
    ip: string | null,
    userAgent: string | null,
): Promise<void> {
    try {
        const { success } = await c.env.CI_KEY_DENIED_AUDIT_LIMIT.limit({
            key: `ci-key-denied:${ip ?? 'unknown'}`,
        });
        if (!success) return;

        const audit = new Audit({
            db: await useAdminDatabase(c),
            action: 'api_key.denied',
            ip,
            userAgent,
        });
        await audit.record('denied', {
            reason: refusal.reason,
            ...(refusal.lookup === undefined ? {} : { lookup: refusal.lookup }),
        });
    } catch (error) {
        console.error('Could not write the api_key.denied audit entry', error);
    }
}

/**
 * Requires a valid CI API key (`Authorization: Bearer sedaia_ci_…`) whose scope is at
 * least `scope`, then stores it in `apiKey`. `publish` satisfies `draft`, not the other
 * way round.
 *
 * Every refusal (no header, malformed token, unknown key, wrong secret, revoked,
 * expired, scope too low) answers the same `401 { error: 'invalid_key' }`. Each refusal
 * counts against the client IP in `CI_KEY_FAIL_RATE_LIMIT`; over it, the answer is 429
 * with `Retry-After`, and one `api_key.denied` audit entry per IP per minute is written.
 * A verified key is limited by `CI_KEY_RATE_LIMIT` (429 over it), and its `last_used_at`
 * and `last_used_ip` are updated at most once a minute.
 *
 * @param scope The lowest scope the route accepts.
 * @return The middleware.
 */
export function requireApiKey(scope: ApiKeyScope) {
    return createMiddleware<AppEnv>(async (c, next) => {
        const result = await verify(c, scope);
        const { ip, userAgent } = requestMeta(c);

        if ('reason' in result) {
            // `wrangler dev` may send no client IP; those requests share one bucket.
            const { success } = await c.env.CI_KEY_FAIL_RATE_LIMIT.limit({
                key: `ci-key-fail:${ip ?? 'unknown'}`,
            });
            if (success) return invalidKey(c);

            await auditDenied(c, result, ip, userAgent);
            return tooManyRequests(c);
        }

        const { row } = result;
        const limited = await c.env.CI_KEY_RATE_LIMIT.limit({
            key: `ci-key:${row.id}`,
        });
        if (!limited.success) return tooManyRequests(c);

        try {
            await touchApiKey(await useAdminDatabase(c), row.id, ip);
        } catch (error) {
            console.error('Could not record the key use', error);
        }

        c.set('apiKey', {
            id: row.id,
            projectId: row.projectId,
            name: row.name,
            scope: row.scope,
            branches: row.branches,
            expiresAt: row.expiresAt,
        });
        return next();
    });
}
