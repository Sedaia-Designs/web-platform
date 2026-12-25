// region Imports
import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import {
    Audit,
    requestMeta,
    sessionPublicId,
    useAdminDatabase,
} from '~/v2/admin/lib';
// endregion

/**
 * The `admin.audit_log` actions the storage routes record. Details always hold the
 * bucket and the key or prefix, plus the level where one applies.
 *
 * - Changes (`upload`, `overwrite`, `move`, `delete`, `grant`, `revoke`) record every
 *   outcome: `success` inside the transaction that makes the change, `failure` for a
 *   bad request (wrong file type, size mismatch), `denied` for missing access.
 * - Reads (`list`, `view`, `list_grants`, `usage`, `analytics`) record refusals only
 *   (`denied`), plus `failure` when an upstream call fails, so browsing doesn't fill
 *   the log.
 */
export type StorageAction =
    | 'storage.list'
    | 'storage.view'
    | 'storage.upload'
    | 'storage.overwrite'
    | 'storage.move'
    | 'storage.delete'
    | 'storage.list_grants'
    | 'storage.grant'
    | 'storage.revoke'
    | 'storage.usage'
    | 'storage.analytics';

/**
 * Sets up the audit for one storage request, under the signed-in session's user. Call it
 * after `requireSession()` has run, which every storage route has.
 *
 * @param c The request context.
 * @param action What the request does.
 * @return The audit, with its user, IP and user agent filled in.
 */
export async function storageAudit(
    c: Context<AppEnv>,
    action: StorageAction,
): Promise<Audit> {
    const { session, hash } = c.get('adminSession')!;
    const { ip, userAgent } = requestMeta(c);

    return new Audit({
        db: await useAdminDatabase(c),
        userId: session.user_id,
        username: session.username,
        action,
        ip,
        userAgent,
        sessionId: await sessionPublicId(hash),
    });
}
