// region Imports
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Client } from 'pg';
import type { z } from 'zod';
import type { AppEnv } from '~/env.ts';
import { STORAGE_BODY_MAX_BYTES } from '~/v2/admin/constants.ts';
import {
    type Audit,
    consumeDanger,
    InvalidAttempt,
    type SessionRow,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { type AccessCheck, resolveGrants, type StorageGrant } from './access';
// endregion

/**
 * What every storage route starts from, and the answers they share. Each route:
 *
 * 1. parses its query or body ({@link parse});
 * 2. loads the caller's session and grants ({@link openStorageRequest});
 * 3. sets up its audit (`storageAudit`);
 * 4. checks access (`checkAccess`), answering {@link refuse} when it fails;
 * 5. looks up any other user or row the request names.
 */

// region Request setup
/** The signed-in caller, as every storage route sees them. */
export interface StorageRequest {
    /** The caller's profile: id, username, display name and role. */
    session: SessionRow;
    /** The session cookie's hash, for consuming a danger confirmation. */
    hash: Uint8Array;
    db: Client;
    /** The caller's grants, from `resolveGrants`. */
    grants: StorageGrant[];
}

/**
 * Loads the caller's profile and grants. Call it after `requireSession()`, which every
 * storage route has.
 *
 * @param c The request context.
 * @return The caller's session, cookie hash, database client and grants.
 */
export async function openStorageRequest(
    c: Context<AppEnv>,
): Promise<StorageRequest> {
    const { session, hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    return { session, hash, db, grants: await resolveGrants(db, session) };
}

/** Answers 413 for a storage request body over `STORAGE_BODY_MAX_BYTES`. */
export const storageBodyLimit = bodyLimit({
    maxSize: STORAGE_BODY_MAX_BYTES,
    onError: (c) => c.json<ErrorResponse>({ error: 'Request too large' }, 413),
});

/**
 * Reads the JSON body. A body that isn't valid JSON reads as `null`, which the
 * route's schema then refuses.
 */
export function readJson(c: Context<AppEnv>): Promise<unknown> {
    return c.req.json().catch(() => null);
}
// endregion

// region Parsing
/** The outcome of {@link parse}. */
export type Parsed<T> = { ok: true; data: T } | { ok: false; message: string };

/**
 * Validates a query, body or path parameters against a schema.
 *
 * @param schema The route's schema, from schemas.ts.
 * @param input What the request sent.
 * @return The parsed data, or the first issue as `path: message`, in the shape
 *     `createRouter()` uses for its own validation errors.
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
/**
 * Answers 400 for a request that failed {@link parse}. Changes record it as a
 * `failure`; reads pass no audit, since they record refusals only.
 *
 * @param c The request context.
 * @param message The parse error.
 * @param audit The route's audit, for a route that changes something.
 * @return The error response.
 */
export async function badRequest(
    c: Context<AppEnv>,
    message: string,
    audit?: Audit,
): Promise<Response> {
    await audit?.record('failure', { reason: 'invalid_request', message });
    return c.json<ErrorResponse>({ error: message }, 400);
}

/**
 * Answers a failed access check and records it as `denied`: 404 when the caller can't
 * `read` the path, 403 when they can read it but need more.
 *
 * @param c The request context.
 * @param audit The route's audit.
 * @param check The failed check.
 * @param details What was asked for: bucket, key or prefix, and so on.
 * @return The error response.
 */
export function refuse(
    c: Context<AppEnv>,
    audit: Audit,
    check: Extract<AccessCheck, { ok: false }>,
    details: Record<string, unknown>,
): Promise<Response> {
    const notFound = check.status === 404;
    return audit.fail(
        'denied',
        new InvalidAttempt(
            c,
            notFound ? 'Not found' : 'Forbidden',
            check.status,
        ),
        {
            reason: notFound ? 'no_read_access' : 'insufficient_level',
            level: check.level,
            ...details,
        },
    );
}

/**
 * Answers 404 for a row that doesn't exist or isn't the caller's, such as an upload
 * or a grant, and records it as `denied`.
 *
 * @param c The request context.
 * @param audit The route's audit.
 * @param details Why, as `{ reason }`, and what was asked for.
 * @return The error response.
 */
export function notFound(
    c: Context<AppEnv>,
    audit: Audit,
    details: Record<string, unknown>,
): Promise<Response> {
    return audit.fail(
        'denied',
        new InvalidAttempt(c, 'Not found', 404),
        details,
    );
}

/**
 * Uses up the session's danger confirmation (`/auth/check`) before an overwrite or a
 * delete. Call it after the access check passes, so a refused request leaves the
 * confirmation unused.
 *
 * @param c The request context.
 * @param request The caller, from {@link openStorageRequest}.
 * @param audit The route's audit.
 * @param details What the action targets.
 * @return `null` when a confirmation was used up; otherwise the 403 to answer.
 */
export async function useConfirmation(
    c: Context<AppEnv>,
    request: StorageRequest,
    audit: Audit,
    details: Record<string, unknown>,
): Promise<Response | null> {
    if (await consumeDanger(request.db, request.hash)) return null;
    return audit.fail(
        'denied',
        new InvalidAttempt(c, 'Confirmation required', 403),
        { reason: 'confirmation_required', ...details },
    );
}

/** Answers 501 where a route's work isn't written yet. Records nothing. */
export function notImplemented(c: Context<AppEnv>): Response {
    return c.json<ErrorResponse>({ error: 'Not implemented' }, 501);
}
// endregion
