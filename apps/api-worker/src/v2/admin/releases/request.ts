// region Imports
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { z } from 'zod';
import type { AppEnv } from '~/env.ts';
import { catalogReleasesTag, purgeCache } from '~/lib/cache-purge.ts';
import { RELEASE_BODY_MAX_BYTES } from '~/v2/admin/constants.ts';
import type { Audit } from '~/v2/admin/lib';
import { releaseAudit, type ReleaseAction } from './audit';
import { releaseError } from './errors';
import type { ReleaseErrorCode } from './types';
// endregion

/** What every release route uses to read its request and answer the common refusals. */

// region Reading
/** Answers 413 for a release request body over `RELEASE_BODY_MAX_BYTES`. */
export const releaseBodyLimit = bodyLimit({
    maxSize: RELEASE_BODY_MAX_BYTES,
    onError: (c) =>
        c.json({ code: 'invalid_request', message: 'Request too large' }, 413),
});

/** Reads the JSON body; one that isn't valid JSON reads as `null`, which every schema refuses. */
export function readJson(c: Context<AppEnv>): Promise<unknown> {
    return c.req.json().catch(() => null);
}

/** The outcome of {@link parse}. */
export type Parsed<T> = { ok: true; data: T } | { ok: false; message: string };

/**
 * Validates a body or parameter against a schema.
 *
 * @return The parsed data, or the first issue as `path: message`, in the shape `createRouter()`
 *     uses for its own validation errors.
 */
export function parse<S extends z.ZodType>(
    schema: S,
    input: unknown,
): Parsed<z.infer<S>> {
    const result = schema.safeParse(input);
    if (result.success) return { ok: true, data: result.data };
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return {
        ok: false,
        message: `${where}${issue?.message ?? 'Invalid request'}`,
    };
}
// endregion

// region Answers
/** Answers 400 for a request that failed {@link parse}, recorded as a `failure`. */
export async function badRequest(
    c: Context<AppEnv>,
    audit: Audit,
    message: string,
    details: Record<string, unknown> = {},
): Promise<Response> {
    await audit.record('failure', {
        reason: 'invalid_request',
        message,
        ...details,
    });
    return releaseError(c, 400, 'invalid_request', message);
}

/** Answers 404 for a project or release that doesn't exist. */
export function notFound(c: Context<AppEnv>): Response {
    return releaseError(c, 404, 'not_found', 'Not found');
}

/** Answers 409 `stale_row` for an edit made from an out-of-date copy, recorded as a `failure`. */
export async function staleRow(
    c: Context<AppEnv>,
    audit: Audit,
    details: Record<string, unknown>,
    what: 'project' | 'release' | 'build' | 'listing',
): Promise<Response> {
    await audit.record('failure', { reason: 'stale_row', ...details });
    return releaseError(
        c,
        409,
        'stale_row',
        `This ${what} was changed since you opened it. Reload it to see the changes, then edit again.`,
    );
}

/** Answers 409 `conflict`, recorded as a `failure` with `reason`. */
export async function conflict(
    c: Context<AppEnv>,
    audit: Audit,
    reason: string,
    message: string,
    details: Record<string, unknown>,
): Promise<Response> {
    await audit.record('failure', { reason, message, ...details });
    return releaseError(c, 409, 'conflict', message);
}

/**
 * Answers 422 for a listing whose platform refused it on save (`code` is the sync's failure,
 * such as `listing_not_found`), recorded as a `failure` with its reason.
 */
export async function unprocessable(
    c: Context<AppEnv>,
    audit: Audit,
    code: ReleaseErrorCode,
    message: string,
    details: Record<string, unknown>,
): Promise<Response> {
    await audit.record('failure', { reason: code, message, ...details });
    return releaseError(c, 422, code, message);
}

/** A request the route refuses once it has looked at the release. */
export interface Refusal {
    status: 400 | 409;
    /** The audit entry's `reason`. */
    reason: string;
    message: string;
}

/** Answers a {@link Refusal}: 400 `invalid_request` or 409 `conflict`, recorded as a `failure`. */
export function refuse(
    c: Context<AppEnv>,
    audit: Audit,
    refusal: Refusal,
    details: Record<string, unknown>,
): Promise<Response> {
    return refusal.status === 400
        ? badRequest(c, audit, refusal.message, details)
        : conflict(c, audit, refusal.reason, refusal.message, details);
}

/** Answers 502 `r2_error` for a failed R2 call, recorded as a `failure` with its message. */
export async function r2Failure(
    c: Context<AppEnv>,
    audit: Audit,
    error: unknown,
    details: Record<string, unknown>,
): Promise<Response> {
    const message = error instanceof Error ? error.message : String(error);
    await audit.record('failure', { reason: 'r2_error', message, ...details });
    return releaseError(
        c,
        502,
        'r2_error',
        'The file storage could not be reached. Try again.',
    );
}
// endregion

// region Cache
/**
 * Purges a project's public release catalog after a change to one of its published or
 * scheduled releases, and the CDN URLs of any R2 `keys` removed. A failed purge doesn't undo the change; it's audited as
 * `catalog.cache.purge`, and the catalog's own expiry catches up.
 *
 * @param auditFor Makes the audit for a failed purge; a session's by default, so a request
 *     without a session (a CI key's) passes its own.
 */
export async function purgeCatalog(
    c: Context<AppEnv>,
    projectSlug: string,
    releaseId: string,
    keys: string[] = [],
    auditFor: (action: ReleaseAction) => Promise<Audit> = (action) =>
        releaseAudit(c, action),
): Promise<void> {
    await purgeProjectCatalog(
        c,
        projectSlug,
        { id: releaseId },
        keys,
        auditFor,
    );
}

/**
 * {@link purgeCatalog} for a change to a project's marketplace listings, which has no release;
 * `details` (such as `{ listingId }`) go in the failure's audit entry.
 */
export async function purgeListingsCatalog(
    c: Context<AppEnv>,
    projectSlug: string,
    details: Record<string, unknown>,
): Promise<void> {
    await purgeProjectCatalog(c, projectSlug, details);
}

async function purgeProjectCatalog(
    c: Context<AppEnv>,
    projectSlug: string,
    details: Record<string, unknown>,
    keys: string[] = [],
    auditFor: (action: ReleaseAction) => Promise<Audit> = (action) =>
        releaseAudit(c, action),
): Promise<void> {
    const tags = [catalogReleasesTag(projectSlug)];
    const result = await purgeCache(c.env, { tags, keys });
    if (result.status !== 'failed') return;
    const audit = await auditFor('catalog.cache.purge');
    await audit.record('failure', {
        ...details,
        tags,
        ...(keys.length > 0 && { keys }),
        message: result.message,
    });
}
// endregion
